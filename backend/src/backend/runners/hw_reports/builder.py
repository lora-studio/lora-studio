"""Build and validate anonymous HardwareReportV1 payloads from completed training jobs."""

from __future__ import annotations

import hashlib
import json
import math
import os
import platform
import re
from datetime import datetime
from pathlib import Path
from typing import Any

from backend.config import APP_VERSION
from backend.runners.ai_toolkit.config_builder import is_video_training_config
from backend.runners.engine_installer import inspect_ai_toolkit_engine
from backend.runners.hw_reports.schemas import (
    AccelBackendV1,
    CpuArchV1,
    EngineV1,
    FailureCodeV1,
    GpuVendorV1,
    HardwareReportHardware,
    HardwareReportPreviewResponse,
    HardwareReportProfile,
    HardwareReportResult,
    HardwareReportSystem,
    HardwareReportV1,
    OsFamilyV1,
    OutcomeV1,
    RunModeV1,
)
from backend.runners.mflux import inspect_mflux_engine
from backend.runners.registry import get_base_models
from backend.runners.schemas import TrainingJob
from backend.system.profiler import collect_system_info, infer_nvidia_architecture
from backend.system.settings import get_app_settings

MAX_REPORT_BYTES = 4096
REMOTE_HW_SNAPSHOT_FILENAME = "remote_hw_snapshot.json"

_MODEL_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")
_VERSION_RE = re.compile(r"^[a-zA-Z0-9._+-]{1,40}$")
_ARCH_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
_PYTHON_MINOR_RE = re.compile(r"^(\d+\.\d{1,2})")

_NON_HARDWARE_FAILURE_REASONS: dict[str, str] = {
    "hf_gated_repo": "Failed because of Hugging Face gated repository access.",
    "hf_rate_limit": "Failed because of Hugging Face rate limiting.",
    "disk_full": "Failed because of insufficient disk space.",
    "engine_not_ready": "Failed because the training engine was not ready.",
    "network_error": "Failed because of a network error while downloading files.",
    "dataset_error": "Failed because of a dataset export error.",
    "interrupted": "Failed because the run was interrupted by a restart.",
}


def detect_run_mode(job_engine: str) -> RunModeV1:
    """Resolve run_mode ('desktop', 'headless', or 'remote') for the report payload."""
    if job_engine == "remote":
        return "remote"
    explicit = os.environ.get("LORA_STUDIO_RUN_MODE", "").strip().lower()
    if explicit in {"desktop", "headless"}:
        return "desktop" if explicit == "desktop" else "headless"
    if (
        os.environ.get("LORA_STUDIO_INSTALL_DIR", "").strip()
        or os.environ.get("LORA_STUDIO_DIST", "").strip()
    ):
        return "headless"
    return "desktop"


def compute_dedupe_key(effective_job_id: str, outcome: str, steps_completed: int) -> str:
    """Generate a deterministic SHA-256 dedupe key matching the API contract."""
    raw = f"lora-studio:hw-report:v1:{effective_job_id}:{outcome}:{steps_completed}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _clean_opt_str(value: Any, max_len: int) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    return cleaned[:max_len]


def _clean_version(value: Any) -> str | None:
    cleaned = _clean_opt_str(value, 40)
    if cleaned and _VERSION_RE.match(cleaned):
        return cleaned
    return None


def _normalize_cpu_arch(raw_machine: Any) -> CpuArchV1:
    val = str(raw_machine or "").strip().lower()
    if val in {"x86_64", "amd64", "x64"}:
        return "x86_64"
    if val in {"arm64", "aarch64"}:
        return "arm64"
    return "other"


def _normalize_os_family(os_name: str | None, *, is_wsl: bool = False) -> OsFamilyV1:
    lower = (os_name or platform.system()).strip().lower()
    if lower.startswith("win"):
        return "windows"
    if lower.startswith("darwin") or lower.startswith("mac"):
        return "macos"
    return "wsl2" if is_wsl else "linux"


def _format_remote_os_label(
    os_name: str | None,
    os_version: str | None,
    *,
    is_wsl: bool = False,
) -> str:
    if is_wsl and _normalize_os_family(os_name, is_wsl=True) == "wsl2":
        return "Linux (WSL2)"
    label = f"{(os_name or '').strip()} {(os_version or '').strip()}".strip()
    if not label:
        family = _normalize_os_family(os_name)
        label = {"windows": "Windows", "macos": "macOS", "linux": "Linux", "wsl2": "Linux (WSL2)"}[
            family
        ]
    return label[:64]


def _extract_python_minor(raw_version: Any) -> str | None:
    if not isinstance(raw_version, str):
        return None
    match = _PYTHON_MINOR_RE.match(raw_version.strip())
    return match.group(1) if match else None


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


def _positive_bounded_int(value: Any, maximum: int) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        parsed = int(value)
    except TypeError, ValueError:
        return None
    if parsed <= 0 or parsed > maximum:
        return None
    return parsed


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
    if _ARCH_RE.match(cleaned):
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

    if job.base_model.lower() == "custom" or not _MODEL_ID_RE.match(job.base_model):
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
    if diag_code == "cuda_oom":
        return ("failed", "cuda_oom")
    if diag_code == "system_ram_oom":
        return ("failed", "system_ram_oom")
    if diag_code == "missing_cuda":
        return ("failed", "missing_cuda")
    if diag_code == "missing_dependency":
        return ("failed", "missing_dependency")
    return ("failed", "unknown")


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
    app_version = _clean_version(APP_VERSION) or "0.1.0"
    engine: EngineV1 = "mflux" if job.engine == "mflux" else "ai-toolkit"
    engine_version: str | None = None
    cpu_arch: CpuArchV1 = _normalize_cpu_arch(platform.machine())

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
        remote_ver = _clean_version(snapshot.get("remote_version"))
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
        os_name = _clean_opt_str(env_data.get("os_name"), 64)
        os_version = _clean_opt_str(env_data.get("os_version"), 64)
        os_ver_lower = (os_version or "").lower()
        remote_is_wsl = (
            bool(env_data.get("is_wsl")) or "microsoft" in os_ver_lower or "wsl" in os_ver_lower
        )
        os_family = _normalize_os_family(os_name, is_wsl=remote_is_wsl)
        os_label = _format_remote_os_label(os_name, os_version, is_wsl=remote_is_wsl)
        python_minor = _extract_python_minor(env_data.get("python_version"))
        ram_total_mb = int(mem_data.get("total_mb") or 1024)
        raw_torch = eng_health_data.get("torch_version") or env_data.get("torch_version")
        has_rocm = bool(
            eng_health_data.get("torch_rocm_available") or env_data.get("torch_rocm_available")
        )
        has_mps = bool(env_data.get("torch_mps_available"))
        engine_version = _clean_version(
            eng_health_data.get("mflux_version")
            if engine == "mflux"
            else eng_health_data.get("git_commit")
        )
        cpu_arch = _normalize_cpu_arch(snapshot.get("cpu_arch") or "x86_64")
    else:
        from backend.system.diagnostics.formatting import detect_issue_os_label

        sys_info = collect_system_info()
        gpus = [g.model_dump() for g in sys_info.gpus]
        env_data = sys_info.environment.model_dump()
        os_family = _normalize_os_family(
            sys_info.environment.os_name, is_wsl=bool(sys_info.environment.is_wsl)
        )
        os_label = detect_issue_os_label()[:64]
        python_minor = _extract_python_minor(sys_info.environment.python_version)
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
        engine_version = _clean_version(
            eng_health.mflux_version if engine == "mflux" else eng_health.git_commit
        )

    if gpus:
        primary = gpus[0]
        raw_vendor = str(primary.get("vendor") or "cpu").strip().lower()
        gpu_vendor: GpuVendorV1
        if raw_vendor == "nvidia":
            gpu_vendor = "nvidia"
        elif raw_vendor == "amd":
            gpu_vendor = "amd"
        elif raw_vendor == "apple":
            gpu_vendor = "apple"
        elif raw_vendor == "intel":
            gpu_vendor = "intel"
        else:
            gpu_vendor = "cpu"
        gpu_name_raw = _clean_opt_str(primary.get("name"), 160) or "Unknown GPU"
        gpu_count = max(1, min(16, len(gpus)))
        vram_total_mb = max(0, min(2_097_152, int(primary.get("vram_total_mb") or 0)))
        gpu_arch = _clean_opt_str(primary.get("architecture"), 64)
        compute_capability = _clean_opt_str(primary.get("compute_capability"), 16)
        if gpu_vendor == "nvidia" and gpu_arch is None and compute_capability is not None:
            gpu_arch = infer_nvidia_architecture(compute_capability)
        supports_bf16 = bool(primary.get("supports_bf16"))
        supports_fp8 = bool(primary.get("supports_fp8"))
        cuda_version = _clean_opt_str(primary.get("cuda_version"), 32)
        rocm_version = _clean_opt_str(primary.get("rocm_version"), 32)
        driver_version = _clean_opt_str(primary.get("driver_version"), 48)
    else:
        gpu_vendor = "cpu"
        gpu_name_raw = "CPU"
        gpu_count = 1
        vram_total_mb = 0
        gpu_arch = None
        compute_capability = None
        supports_bf16 = False
        supports_fp8 = False
        cuda_version = None
        rocm_version = None
        driver_version = None

    ram_total_gb = max(1, min(4096, int(round(ram_total_mb / 1024.0))))
    torch_version = _clean_opt_str(raw_torch, 48)
    if torch_version and torch_version.lower() == "installed":
        torch_version = None

    accel_backend = _resolve_accel_backend(
        engine,
        gpu_vendor,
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
    preset_id = _clean_opt_str(job.config.preset_id, 64)
    if preset_id and not _MODEL_ID_RE.match(preset_id):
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
            hardware=HardwareReportHardware(
                gpu_vendor=gpu_vendor,
                gpu_name_raw=gpu_name_raw,
                gpu_count=gpu_count,
                vram_total_mb=vram_total_mb,
                gpu_arch=gpu_arch,
                compute_capability=compute_capability,
                supports_bf16=supports_bf16,
                supports_fp8=supports_fp8,
                ram_total_gb=ram_total_gb,
                cpu_arch=cpu_arch,
            ),
            system=HardwareReportSystem(
                os_family=os_family,
                os_label=os_label,
                accel_backend=accel_backend,
                cuda_version=cuda_version,
                rocm_version=rocm_version,
                driver_version=driver_version,
                torch_version=torch_version,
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
                peak_vram_mb=_positive_bounded_int(job.peak_vram_mb, 2_097_152),
                peak_ram_mb=_positive_bounded_int(job.peak_ram_mb, 4_194_304),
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
