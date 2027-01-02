from __future__ import annotations

import asyncio
import contextlib
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import TYPE_CHECKING

from backend.process_utils import (
    apply_no_color_env,
    clean_subprocess_line,
    strip_inherited_python_env,
    terminate_process_tree,
)
from backend.runners.ai_toolkit.log_parser import (
    parse_training_log_line,
    parse_training_phase_line,
)
from backend.runners.ai_toolkit.win_pin_guard import apply_windows_pin_memory_guard_env
from backend.runners.hardware_monitor import PeakMemoryTracker
from backend.runners.jobs.storage import _scan_samples
from backend.system.gpu.amd import apply_rocm_runtime_env, get_primary_amd_architecture
from backend.system.settings import build_hf_env

if TYPE_CHECKING:
    from backend.runners.jobs.manager import TrainingManager, _ActiveJob


def apply_cuda_alloc_env(
    env: dict[str, str],
    *,
    is_amd_rocm: bool = False,
    platform_name: str | None = None,
) -> dict[str, str]:
    """Set a safe default PyTorch CUDA allocator config to curb multi-bucket VRAM fragmentation."""
    if env.get("PYTORCH_CUDA_ALLOC_CONF") or env.get("PYTORCH_ALLOC_CONF"):
        return env
    plat = platform_name or sys.platform
    if plat == "win32" or is_amd_rocm:
        env["PYTORCH_CUDA_ALLOC_CONF"] = "max_split_size_mb:128"
    else:
        env["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
    return env


def run_ai_toolkit_subprocess(
    manager: TrainingManager,
    loop: asyncio.AbstractEventLoop,
    job_id: str,
    active: _ActiveJob,
    runner_py: str,
    venv_dir: Path | None,
    run_py: Path,
    config_file: Path,
    work_dir: Path,
    *,
    is_rocm: bool = False,
) -> int:
    with active.lock:
        if active.cancelled:
            return 0
        use_rocm = is_rocm or active.is_rocm

    env = apply_no_color_env(build_hf_env())
    if venv_dir is not None:
        strip_inherited_python_env(env)
        env["VIRTUAL_ENV"] = str(venv_dir)
        bin_dir = venv_dir / ("Scripts" if sys.platform == "win32" else "bin")
        if bin_dir.is_dir():
            existing_path = env.get("PATH", "")
            env["PATH"] = f"{bin_dir}{os.pathsep}{existing_path}" if existing_path else str(bin_dir)
    amd_arch = (
        get_primary_amd_architecture() if use_rocm and sys.platform.startswith("linux") else None
    )
    env = apply_windows_pin_memory_guard_env(
        apply_cuda_alloc_env(
            apply_rocm_runtime_env(env, is_amd_rocm=use_rocm, gpu_architecture=amd_arch),
            is_amd_rocm=use_rocm,
        ),
        is_amd_rocm=use_rocm,
    )
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"

    creationflags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    proc: subprocess.Popen[str] | None = None
    tracker = PeakMemoryTracker(
        pid_getter=lambda: active.process.pid if active.process is not None else None
    )
    try:
        proc = subprocess.Popen(
            [runner_py, str(run_py), str(config_file)],
            cwd=str(run_py.parent),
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
            parsed = parse_training_log_line(line)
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
                phase_info = parse_training_phase_line(line, cur_step)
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
            if now_mono - last_sample_scan >= 2.5 or "sample" in line.lower():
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

        # Final sample pass after process exit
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
