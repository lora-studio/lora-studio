"""Build and validate anonymous HardwareReportV1 payloads from completed training jobs."""

from __future__ import annotations

import hashlib
import json
import math
import platform
import re
from datetime import datetime
from pathlib import Path
from typing import Any

from backend.config import APP_VERSION
from backend.runners.ai_toolkit.config_builder import is_video_training_config
from backend.runners.catalog.registry import get_base_models
from backend.runners.engine_installer import inspect_ai_toolkit_engine
from backend.runners.hw_reports.common import (
    ARCH_RE,
    COMMON_NON_HARDWARE_FAILURE_REASONS,
    MAX_REPORT_BYTES,
    MODEL_ID_RE,
    clean_opt_str,
    clean_version,
    detect_run_mode,
    extract_python_minor,
    map_hardware_failure_code,
    normalize_cpu_arch,
    normalize_hardware_snapshot,
    normalize_os_family,
    positive_bounded_int,
)
from backend.runners.hw_reports.schemas import (
    AccelBackendV1,
    CpuArchV1,
    EngineV1,
    FailureCodeV1,
    GpuVendorV1,
    HardwareReportPreviewResponse,
    HardwareReportProfile,
    HardwareReportResult,
    HardwareReportSystem,
    HardwareReportV1,
    OutcomeV1,
)
from backend.runners.mflux import inspect_mflux_engine
from backend.runners.schemas import TrainingJob
from backend.system.profiler import collect_system_info
from backend.system.settings import get_app_settings

REMOTE_HW_SNAPSHOT_FILENAME = "remote_hw_snapshot.json"

_NON_HARDWARE_FAILURE_REASONS: dict[str, str] = {
    **COMMON_NON_HARDWARE_FAILURE_REASONS,
    "engine_not_ready": "Failed because the training engine was not ready.",
    "dataset_error": "Failed because of a dataset export error.",
}


def compute_dedupe_key(effective_job_id: str, outcome: str, steps_completed: int) -> str:
    """Generate a deterministic SHA-256 dedupe key matching the API contract."""
    raw = f"lora-studio:hw-report:v1:{effective_job_id}:{outcome}:{steps_completed}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _format_remote_os_label(
    os_name: str | None,
    os_version: str | None,
    *,
    is_wsl: bool = False,
) -> str:
    if is_wsl and normalize_os_family(os_name, is_wsl=True) == "wsl2":
        return "Linux (WSL2)"
    label = f"{(os_name or '').strip()} {(os_version or '').strip()}".strip()
    if not label:
        family = normalize_os_family(os_name)
        label = {"windows": "Windows", "macos": "macOS", "linux": "Linux", "wsl2": "Linux (WSL2)"}[
            family
        ]
    return label[:64]


def _compute_duration_sec(started_at: str | None, finished_at: str | None) -> int | None:
    if not started_at or not finished_at:
        return None
    try:
        start = datetime.fromisoformat(started_at)
        end = datetime.fromisoformat(finished_at)
    except ValueError:
        return None
    delta = int(round((end - start).total_seconds()))
    if delta < 0:
        return 0
    return min(604_800, delta)


def _compute_avg_steps_per_sec(
    job: TrainingJob,
    duration_sec: int | None,
) -> float | None:
    samples = [
        float(m.steps_per_sec)
        for m in job.metrics
        if m.steps_per_sec is not None
        and math.isfinite(m.steps_per_sec)
        and 0.0 < m.steps_per_sec <= 10_000.0
    ]
    if samples:
        avg = round(sum(samples) / len(samples), 3)
        if 0.0 < avg <= 10_000.0:
            return avg

    if (
        job.steps_per_sec is not None
        and math.isfinite(job.steps_per_sec)
        and 0.0 < job.steps_per_sec <= 10_000.0
    ):
        return round(float(job.steps_per_sec), 3)

    if duration_sec is not None and duration_sec > 0 and job.current_step > 0:
        est = round(job.current_step / duration_sec, 3)
        if 0.0 < est <= 10_000.0:
            return est

    return None


def _load_remote_snapshot(work_dir: str) -> dict[str, Any] | None:
    if not work_dir:
        return None
    snapshot_path = Path(work_dir) / REMOTE_HW_SNAPSHOT_FILENAME
    if not snapshot_path.is_file():
        return None
    try:
        data = json.loads(snapshot_path.read_text(encoding="utf-8"))
    except OSError, json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


def _resolve_model_arch(job: TrainingJob) -> str:
    models = get_base_models()
    meta = models.get(job.base_model)
    candidate = meta.arch if meta else (job.config.custom_model_arch or job.base_model)
    cleaned = str(candidate or "unknown").strip()
    if ARCH_RE.match(cleaned):
        return cleaned
    sanitized = re.sub(r"[^a-zA-Z0-9_-]+", "-", cleaned).strip("-")[:64]
    return sanitized or "unknown"


def _resolve_accel_backend(
    engine: EngineV1,
    gpu_vendor: GpuVendorV1,
    *,
    has_rocm: bool,
    has_mps: bool,
) -> AccelBackendV1:
    if engine == "mflux":
        return "mlx"
    if gpu_vendor == "nvidia":
        return "cuda"
    if gpu_vendor == "amd" or has_rocm:
        return "rocm"
    if gpu_vendor == "apple" or has_mps:
        return "mps"
    return "cpu"


def _ineligible(job: TrainingJob, api_url: str, reason: str) -> HardwareReportPreviewResponse:
    return HardwareReportPreviewResponse(
        eligible=False,
        ineligible_reason=reason,
        already_submitted=job.hw_report_status in {"submitted", "duplicate"},
        report_status=job.hw_report_status,
        report_id=job.hw_report_id,
        submitted_at=job.hw_report_submitted_at,
        api_url=api_url,
        payload=None,
    )


def _check_eligibility(
    job: TrainingJob,
) -> tuple[OutcomeV1, FailureCodeV1 | None] | str:
    if job.status not in {"completed", "failed", "stopped"}:
        return "Only finished training runs (completed, stopped, or failed) can be reported."

    if job.config.dry_run:
        return "Dry-run verification jobs are excluded from hardware reports."

    if job.base_model.lower() == "custom" or not MODEL_ID_RE.match(job.base_model):
        return "Reports for custom models are not accepted by the compatibility matrix."

    steps_total = int(job.total_steps or job.config.steps)
    steps_completed = max(0, min(100_000, int(job.current_step)))
    if steps_total < 10 or steps_total > 100_000:
        return "Training run step count is outside the accepted range (10–100,000)."

    outcome: OutcomeV1
    if job.status == "completed":
        outcome = "completed"
        min_completed = min(20, steps_total)
        if steps_completed < min_completed:
            return f"Completed runs must reach at least {min_completed} steps."
        return (outcome, None)

    if job.status == "stopped":
        outcome = "stopped"
        if steps_completed < 20:
            return "Stopped runs must complete at least 20 steps to be included."
        return (outcome, None)

    # failed
    if job.diagnosis is None:
        return ("failed", "unknown")

    diag_code = job.diagnosis.code
    if diag_code in _NON_HARDWARE_FAILURE_REASONS:
        return _NON_HARDWARE_FAILURE_REASONS[diag_code]
    return ("failed", map_hardware_failure_code(diag_code))


def build_hardware_report_preview(job: TrainingJob) -> HardwareReportPreviewResponse:
    """Assemble and validate an anonymous HardwareReportV1 preview for a training job."""
    settings = get_app_settings()
    api_url = settings.hardware_reports_api_url

    eligibility = _check_eligibility(job)
    if isinstance(eligibility, str):
        return _ineligible(job, api_url, eligibility)
    outcome, failure_code = eligibility

    is_remote = job.engine == "remote"
    effective_job_id = job.id
    app_version = clean_version(APP_VERSION) or "0.1.0"
    engine: EngineV1 = "mflux" if job.engine == "mflux" else "ai-toolkit"
    engine_version: str | None = None
    cpu_arch: CpuArchV1 = normalize_cpu_arch(platform.machine())

    if is_remote:
        snapshot = _load_remote_snapshot(job.work_dir)
        if snapshot is None:
            return _ineligible(
                job,
                api_url,
                "Remote GPU hardware details were not recorded for this run.",
            )
        remote_jid = snapshot.get("remote_job_id")
        if isinstance(remote_jid, str) and remote_jid.strip():
            effective_job_id = remote_jid.strip()
        remote_ver = clean_version(snapshot.get("remote_version"))
        if remote_ver:
            app_version = remote_ver
        remote_eng = snapshot.get("remote_engine")
        engine = "mflux" if remote_eng == "mflux" else "ai-toolkit"
        sys_data = snapshot.get("system_info")
        if not isinstance(sys_data, dict):
            return _ineligible(
                job,
                api_url,
                "Remote GPU hardware details were incomplete for this run.",
            )
        eng_health_data = (
            snapshot.get("engine_health") if isinstance(snapshot.get("engine_health"), dict) else {}
        )
        gpus = [g for g in (sys_data.get("gpus") or []) if isinstance(g, dict)]
        env_data = (
            sys_data.get("environment") if isinstance(sys_data.get("environment"), dict) else {}
        )
        mem_data = sys_data.get("memory") if isinstance(sys_data.get("memory"), dict) else {}
        os_name = clean_opt_str(env_data.get("os_name"), 64)
        os_version = clean_opt_str(env_data.get("os_version"), 64)
        os_ver_lower = (os_version or "").lower()
        remote_is_wsl = (
            bool(env_data.get("is_wsl")) or "microsoft" in os_ver_lower or "wsl" in os_ver_lower
        )
        os_family = normalize_os_family(os_name, is_wsl=remote_is_wsl)
        os_label = _format_remote_os_label(os_name, os_version, is_wsl=remote_is_wsl)
        python_minor = extract_python_minor(env_data.get("python_version"))
        ram_total_mb = int(mem_data.get("total_mb") or 1024)
        raw_torch = eng_health_data.get("torch_version") or env_data.get("torch_version")
        has_rocm = bool(
            eng_health_data.get("torch_rocm_available") or env_data.get("torch_rocm_available")
        )
        has_mps = bool(env_data.get("torch_mps_available"))
        engine_version = clean_version(
            eng_health_data.get("mflux_version")
            if engine == "mflux"
            else eng_health_data.get("git_commit")
        )
        cpu_arch = normalize_cpu_arch(snapshot.get("cpu_arch") or "x86_64")
    else:
        from backend.system.diagnostics.formatting import detect_issue_os_label

        sys_info = collect_system_info()
        gpus = [g.model_dump() for g in sys_info.gpus]
        os_family = normalize_os_family(
            sys_info.environment.os_name, is_wsl=bool(sys_info.environment.is_wsl)
        )
        os_label = detect_issue_os_label()[:64]
        python_minor = extract_python_minor(sys_info.environment.python_version)
        ram_total_mb = int(sys_info.memory.total_mb)
        eng_health = (
            inspect_mflux_engine(job.config.ai_toolkit_path)
            if engine == "mflux"
            else inspect_ai_toolkit_engine(job.config.ai_toolkit_path)
        )
        raw_torch = eng_health.torch_version or sys_info.environment.torch_version
        has_rocm = bool(
            eng_health.torch_rocm_available or sys_info.environment.torch_rocm_available
        )
        has_mps = bool(sys_info.environment.torch_mps_available)
        engine_version = clean_version(
            eng_health.mflux_version if engine == "mflux" else eng_health.git_commit
        )

    hw = normalize_hardware_snapshot(
        gpus,
        ram_total_mb=ram_total_mb,
        raw_torch=raw_torch,
        cpu_arch=cpu_arch,
    )

    accel_backend = _resolve_accel_backend(
        engine,
        hw.hardware.gpu_vendor,
        has_rocm=has_rocm,
        has_mps=has_mps,
    )
    if os_family == "windows" and accel_backend == "rocm":
        return _ineligible(
            job,
            api_url,
            "Native Windows AMD ROCm is unsupported; run via WSL2 or native Linux.",
        )

    is_video = is_video_training_config(job.config)
    steps_total = int(job.total_steps or job.config.steps)
    steps_completed = max(0, min(100_000, int(job.current_step)))
    duration_sec = _compute_duration_sec(job.started_at, job.finished_at)
    avg_steps_per_sec = _compute_avg_steps_per_sec(job, duration_sec)
    preset_id = clean_opt_str(job.config.preset_id, 64)
    if preset_id and not MODEL_ID_RE.match(preset_id):
        preset_id = None

    dedupe_key = compute_dedupe_key(effective_job_id, outcome, steps_completed)

    try:
        payload = HardwareReportV1(
            schema_version=1,
            dedupe_key=dedupe_key,
            app_version=app_version,
            run_mode=detect_run_mode(job.engine),
            model_id=job.base_model,
            model_arch=_resolve_model_arch(job),
            modality="video" if is_video else "image",
            preset_id=preset_id,
            engine=engine,
            engine_version=engine_version,
            hardware=hw.hardware,
            system=HardwareReportSystem(
                os_family=os_family,
                os_label=os_label,
                accel_backend=accel_backend,
                cuda_version=hw.cuda_version,
                rocm_version=hw.rocm_version,
                driver_version=hw.driver_version,
                torch_version=hw.torch_version,
                python_minor=python_minor,
            ),
            profile=HardwareReportProfile(
                resolution=list(job.config.resolution[:8]) or [1024],
                dtype=job.config.dtype,
                quantize=bool(job.config.quantize),
                low_vram=bool(job.config.low_vram),
                gradient_checkpointing=bool(job.config.gradient_checkpointing),
                cache_text_embeddings=bool(job.config.cache_text_embeddings),
                optimizer=job.config.optimizer,
                lora_rank=int(job.config.lora_rank),
                lora_alpha=int(job.config.lora_alpha),
                batch_size=int(job.config.batch_size),
                gradient_accumulation=int(job.config.gradient_accumulation),
                preview_mode=job.config.preview_mode,
                video_num_frames=int(job.config.video_num_frames) if is_video else None,
                video_fps=int(job.config.video_fps) if is_video else None,
            ),
            result=HardwareReportResult(
                outcome=outcome,
                failure_code=failure_code,
                steps_completed=steps_completed,
                steps_total=steps_total,
                avg_steps_per_sec=avg_steps_per_sec,
                peak_vram_mb=positive_bounded_int(job.peak_vram_mb, 2_097_152),
                peak_ram_mb=positive_bounded_int(job.peak_ram_mb, 4_194_304),
                duration_sec=duration_sec,
            ),
        )
    except ValueError as exc:
        return _ineligible(job, api_url, str(exc))

    encoded = json.dumps(payload.model_dump(mode="json"), separators=(",", ":")).encode("utf-8")
    if len(encoded) > MAX_REPORT_BYTES:
        return _ineligible(
            job,
            api_url,
            f"Report payload exceeded maximum size ({len(encoded)} > {MAX_REPORT_BYTES} bytes).",
        )

    return HardwareReportPreviewResponse(
        eligible=True,
        ineligible_reason=None,
        already_submitted=job.hw_report_status in {"submitted", "duplicate"},
        report_status=job.hw_report_status,
        report_id=job.hw_report_id,
        submitted_at=job.hw_report_submitted_at,
        api_url=api_url,
        payload=payload,
    )


__all__ = [
    "MAX_REPORT_BYTES",
    "REMOTE_HW_SNAPSHOT_FILENAME",
    "build_hardware_report_preview",
    "compute_dedupe_key",
    "detect_run_mode",
]
