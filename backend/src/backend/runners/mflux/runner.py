"""Subprocess runner, log parser, and safe checkpoint extractor for mflux-train."""

from __future__ import annotations

import asyncio
import contextlib
import os
import re
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path
from typing import TYPE_CHECKING, Any

from backend.path_safety import safe_subpath
from backend.process_utils import (
    apply_no_color_env,
    clean_subprocess_line,
    strip_inherited_python_env,
    terminate_process_tree,
)
from backend.runners.ai_toolkit.log_parser import (
    _FETCHING_FILES_RE,
    _extract_percent,
    _format_transfer_suffix,
    format_phase_message,
    is_ignored_phase_line,
)
from backend.runners.hardware_monitor import PeakMemoryTracker
from backend.runners.jobs.storage import _find_latest_safetensors, _scan_samples
from backend.runners.mflux.inspection import inspect_mflux_engine
from backend.runners.schemas import TrainingPhase
from backend.system.settings import build_hf_env

if TYPE_CHECKING:
    from backend.runners.jobs.manager import TrainingManager, _ActiveJob

_MFLUX_STEP_LOSS_RE = re.compile(
    r"step[:=\s]+(?P<step>\d+)(?:\s*/\s*(?P<total>\d+))?.*?"
    r"loss[:=\s]+(?P<loss>[0-9]+(?:\.[0-9]+)?(?:e[+-]?\d+)?)",
    re.IGNORECASE,
)
_MFLUX_LR_RE = re.compile(r"lr[:=\s]+(?P<lr>[0-9]+(?:\.[0-9]+)?(?:e[+-]?\d+)?)", re.IGNORECASE)


def parse_mflux_log_line(line: str, total_steps: int = 0) -> dict[str, Any] | None:
    """Parse step, total_steps, loss, and optional learning rate from mflux-train output."""
    match = _MFLUX_STEP_LOSS_RE.search(line)
    if not match:
        return None
    step = int(match.group("step"))
    raw_total = match.group("total")
    resolved_total = int(raw_total) if raw_total else max(total_steps, step)
    loss = float(match.group("loss"))
    lr_match = _MFLUX_LR_RE.search(line)
    lr = float(lr_match.group("lr")) if lr_match else None
    return {
        "step": step,
        "total_steps": resolved_total,
        "loss": loss,
        "learning_rate": lr,
        "steps_per_sec": None,
    }


def parse_mflux_phase_line(
    line: str,
    current_step: int = 0,
) -> tuple[TrainingPhase, str, int | None] | None:
    """Map mflux-train progress messages to unified TrainingPhase updates."""
    stripped = line.strip()
    if (
        not stripped
        or stripped.startswith(('"', "{", "}", "[", "]"))
        or is_ignored_phase_line(stripped)
    ):
        return None
    lower = stripped.lower()

    fetch_match = _FETCHING_FILES_RE.search(stripped)
    if fetch_match:
        pct = max(0, min(100, int(fetch_match.group("pct"))))
        done = fetch_match.group("done")
        return ("downloading", f"Fetching base model files ({done})", pct)

    if any(tok in lower for tok in ("downloading", "fetching")):
        pct = _extract_percent(stripped)
        suffix = _format_transfer_suffix(stripped)
        if pct is not None or suffix:
            return ("downloading", f"Downloading base model weights{suffix}", pct)
        return (
            "downloading",
            format_phase_message(stripped, "Downloading base model weights"),
            pct,
        )

    if any(tok in lower for tok in ("loading", "unloading", "quantizing")) and any(
        tok in lower for tok in ("flux", "model", "weights", "quant", "vae", "text encoder")
    ):
        pct = _extract_percent(stripped)
        return ("loading_model", format_phase_message(stripped), pct)

    if "saving" in lower or "checkpoint" in lower:
        pct = _extract_percent(stripped)
        return ("saving", format_phase_message(stripped), pct)

    if "generating" in lower or "validation" in lower:
        pct = _extract_percent(stripped)
        return ("sampling", format_phase_message(stripped, "Generating validation samples"), pct)

    if current_step > 0 and "epoch" in lower:
        pct = _extract_percent(stripped)
        return ("training", format_phase_message(stripped), pct)

    return None


def find_latest_mflux_checkpoint_zip(output_dir: Path) -> Path | None:
    """Return the newest .zip checkpoint produced by mflux-train under output_dir."""
    if not output_dir.is_dir():
        return None
    zips: list[tuple[float, Path]] = []
    for path in output_dir.rglob("*.zip"):
        try:
            if path.is_file():
                zips.append((path.stat().st_mtime, path))
        except OSError:
            continue
    if not zips:
        return None
    zips.sort(key=lambda pair: pair[0], reverse=True)
    return zips[0][1]


def _is_safe_zip_member(member_name: str) -> bool:
    normalized = member_name.replace("\\", "/")
    if not normalized or normalized.startswith("/") or ":" in normalized:
        return False
    parts = [part for part in normalized.split("/") if part]
    return ".." not in parts


def extract_all_mflux_checkpoints(output_dir: Path) -> list[Path]:
    """Safely extract all .safetensors adapters from every mflux checkpoint .zip."""
    if not output_dir.is_dir():
        return []
    zips: list[tuple[float, Path]] = []
    for path in output_dir.rglob("*.zip"):
        try:
            if path.is_file():
                zips.append((path.stat().st_mtime, path))
        except OSError:
            continue
    zips.sort(key=lambda pair: (pair[0], pair[1].name))

    output_root = output_dir.resolve()
    extracted_files: list[Path] = []
    for _, zip_path in zips:
        zip_stem = re.sub(r"[^a-zA-Z0-9._-]+", "_", zip_path.stem).strip("._-") or "checkpoint"
        try:
            with zipfile.ZipFile(zip_path, "r") as zf:
                members = [
                    info
                    for info in zf.infolist()
                    if not info.is_dir()
                    and _is_safe_zip_member(info.filename)
                    and Path(info.filename.replace("\\", "/")).name.lower().endswith(".safetensors")
                ]
                for info in members:
                    raw_name = Path(info.filename.replace("\\", "/")).name
                    if len(members) == 1:
                        target_name = f"{zip_stem}.safetensors"
                    else:
                        member_stem = (
                            re.sub(r"[^a-zA-Z0-9._-]+", "_", Path(raw_name).stem).strip("._-")
                            or "lora"
                        )
                        target_name = f"{zip_stem}_{member_stem}.safetensors"
                    dest = safe_subpath(output_dir, target_name)
                    if not dest.resolve().is_relative_to(output_root):
                        continue
                    with zf.open(info, "r") as src, dest.open("wb") as dst:
                        shutil.copyfileobj(src, dst)
                    extracted_files.append(dest)
        except OSError, zipfile.BadZipFile, ValueError:
            continue
    return extracted_files


def extract_mflux_safetensors(output_dir: Path) -> Path | None:
    """Safely extract all mflux checkpoint .zips and return the latest .safetensors adapter."""
    extracted_files = extract_all_mflux_checkpoints(output_dir)
    if extracted_files:
        return extracted_files[-1]
    return _find_latest_safetensors(output_dir)


def run_mflux_subprocess(
    manager: TrainingManager,
    loop: asyncio.AbstractEventLoop,
    job_id: str,
    active: _ActiveJob,
    launch_cmd: list[str],
    config_file: Path,
    work_dir: Path,
    total_steps: int,
    *,
    resume_zip: Path | None = None,
    custom_path: str | None = None,
) -> int:
    """Run mflux-train as a managed subprocess and stream logs, metrics, and samples."""
    with active.lock:
        if active.cancelled:
            return 0

    health = inspect_mflux_engine(custom_path)
    env = apply_no_color_env(build_hf_env())
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    if health.engine_path:
        venv_dir = Path(health.engine_path) / ".venv"
        if venv_dir.is_dir():
            strip_inherited_python_env(env)
            env["VIRTUAL_ENV"] = str(venv_dir)
            bin_dir = venv_dir / ("Scripts" if sys.platform == "win32" else "bin")
            if bin_dir.is_dir():
                existing_path = env.get("PATH", "")
                env["PATH"] = (
                    f"{bin_dir}{os.pathsep}{existing_path}" if existing_path else str(bin_dir)
                )

    cmd = [*launch_cmd, "--config", str(config_file)]
    if resume_zip is not None and resume_zip.is_file():
        cmd.extend(["--resume", str(resume_zip)])

    creationflags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    proc: subprocess.Popen[str] | None = None
    tracker = PeakMemoryTracker(
        pid_getter=lambda: active.process.pid if active.process is not None else None
    )
    try:
        proc = subprocess.Popen(
            cmd,
            cwd=str(work_dir),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            bufsize=1,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            creationflags=creationflags,
        )
        with active.lock:
            if active.cancelled:
                active.process = None
                should_abort = True
            else:
                active.process = proc
                should_abort = False
        if should_abort:
            terminate_process_tree(proc)
            return 0

        tracker.start()
        seen_samples: set[str] = set()
        last_sample_scan = 0.0
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = clean_subprocess_line(raw_line)
            if not line:
                continue
            with contextlib.suppress(RuntimeError):
                loop.call_soon_threadsafe(manager._emit_log, job_id, line)
            parsed = parse_mflux_log_line(line, total_steps=total_steps)
            if parsed:
                with active.lock:
                    active.current_step = parsed["step"]
                point = manager._record_metric(
                    job_id,
                    step=parsed["step"],
                    total_steps=parsed["total_steps"],
                    loss=parsed["loss"],
                    lr=parsed["learning_rate"],
                    steps_per_sec=parsed["steps_per_sec"],
                )
                with contextlib.suppress(RuntimeError):
                    loop.call_soon_threadsafe(manager._set_phase, job_id, "training", None, None)
                    loop.call_soon_threadsafe(
                        manager._broadcast,
                        job_id,
                        {
                            "type": "metric",
                            "metric": point.model_dump(),
                            "current_step": parsed["step"],
                            "total_steps": parsed["total_steps"],
                            "steps_per_sec": parsed["steps_per_sec"],
                        },
                    )
            else:
                with active.lock:
                    cur_step = active.current_step
                phase_info = parse_mflux_phase_line(line, cur_step)
                if phase_info is not None:
                    phase_name, phase_msg, phase_pct = phase_info
                    with contextlib.suppress(RuntimeError):
                        loop.call_soon_threadsafe(
                            manager._set_phase,
                            job_id,
                            phase_name,
                            phase_msg,
                            phase_pct,
                            True,
                        )

            now_mono = time.monotonic()
            if now_mono - last_sample_scan >= 2.5:
                last_sample_scan = now_mono
                for sample in _scan_samples(job_id, work_dir):
                    if sample.filename not in seen_samples:
                        seen_samples.add(sample.filename)
                        with contextlib.suppress(RuntimeError):
                            loop.call_soon_threadsafe(
                                manager._broadcast,
                                job_id,
                                {"type": "sample", "sample": sample.model_dump()},
                            )

        for sample in _scan_samples(job_id, work_dir):
            if sample.filename not in seen_samples:
                seen_samples.add(sample.filename)
                with contextlib.suppress(RuntimeError):
                    loop.call_soon_threadsafe(
                        manager._broadcast,
                        job_id,
                        {"type": "sample", "sample": sample.model_dump()},
                    )

        return proc.wait()
    finally:
        sampled_vram, sampled_ram = tracker.stop()
        with active.lock:
            if sampled_vram is not None:
                active.peak_vram_mb = max(active.peak_vram_mb or 0, sampled_vram)
            if sampled_ram is not None:
                active.peak_ram_mb = max(active.peak_ram_mb or 0, sampled_ram)
        if proc is not None:
            if proc.poll() is None:
                terminate_process_tree(proc)
            if proc.stdout is not None:
                with contextlib.suppress(Exception):
                    proc.stdout.close()
        with active.lock:
            if active.process is proc:
                active.process = None


__all__ = [
    "extract_all_mflux_checkpoints",
    "extract_mflux_safetensors",
    "find_latest_mflux_checkpoint_zip",
    "parse_mflux_log_line",
    "parse_mflux_phase_line",
    "run_mflux_subprocess",
]
