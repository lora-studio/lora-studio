"""Build and validate anonymous DatasetHardwareReportV1 payloads for Dataset Studio runs."""

from __future__ import annotations

import hashlib
import json
import platform
import re
from typing import TYPE_CHECKING, Any

from backend.config import APP_VERSION
from backend.runners.hw_reports.builder import (
    MAX_REPORT_BYTES,
    _clean_opt_str,
    _clean_version,
    _extract_python_minor,
    _normalize_cpu_arch,
    _normalize_os_family,
    _positive_bounded_int,
    detect_run_mode,
)
from backend.runners.hw_reports.dataset_schemas import (
    DatasetAccelBackendV1,
    DatasetEngineV1,
    DatasetHardwareReportPreviewResponse,
    DatasetHardwareReportProfile,
    DatasetHardwareReportResult,
    DatasetHardwareReportSystem,
    DatasetHardwareReportV1,
    DatasetTaskV1,
)
from backend.runners.hw_reports.schemas import (
    FailureCodeV1,
    GpuVendorV1,
    HardwareReportHardware,
    ModalityV1,
    OsFamilyV1,
    OutcomeV1,
)
from backend.system.profiler import collect_system_info, infer_nvidia_architecture
from backend.system.settings import get_app_settings

if TYPE_CHECKING:
    from backend.dataset.worker_runs import DatasetWorkerRun

_MODEL_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")
_EXCLUDED_MODELS = frozenset({"heuristic", "lanczos", "custom"})
_NON_HARDWARE_FAILURE_REASONS: dict[str, str] = {
    "hf_gated_repo": "Failed because of Hugging Face gated repository access.",
    "hf_rate_limit": "Failed because of Hugging Face rate limiting.",
    "disk_full": "Failed because of insufficient disk space.",
    "network_error": "Failed because of a network error while downloading files.",
    "dataset_error": "Failed because of a dataset image error.",
    "interrupted": "Failed because the run was interrupted by a restart.",
}
_VALID_QUANTS = frozenset({"4bit", "bf16", "fp16", "none"})
_VALID_PROMPT_STYLES = frozenset({"detailed", "booru_tags", "concise"})
_VALID_FRAMING = frozenset({"auto", "headshot", "upper_body", "full_body"})
_VALID_SAMPLING = frozenset({"uniform", "scene"})


def compute_dataset_dedupe_key(run_id: str, outcome: str, items_processed: int) -> str:
    raw = f"lora-studio:dataset-hw-report:v1:{run_id}:{outcome}:{items_processed}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _ineligible(
    run: DatasetWorkerRun,
    api_url: str,
    reason: str,
) -> DatasetHardwareReportPreviewResponse:
    return DatasetHardwareReportPreviewResponse(
        eligible=False,
        ineligible_reason=reason,
        already_submitted=run.hw_report_status in {"submitted", "duplicate"},
        report_status=run.hw_report_status,
        report_id=run.hw_report_id,
        submitted_at=run.hw_report_submitted_at,
        api_url=api_url,
        payload=None,
    )


def _normalize_dataset_task(raw_task: str) -> DatasetTaskV1 | None:
    if raw_task == "autotag":
        return "autotag"
    if raw_task == "autocrop":
        return "autocrop"
    if raw_task == "upscale":
        return "upscale"
    if raw_task == "video_caption":
        return "video_caption"
    return None


def _normalize_gpu_vendor(raw_vendor: str) -> GpuVendorV1:
    if raw_vendor == "nvidia":
        return "nvidia"
    if raw_vendor == "amd":
        return "amd"
    if raw_vendor == "apple":
        return "apple"
    if raw_vendor == "intel":
        return "intel"
    return "cpu"


def _check_dataset_eligibility(
    run: DatasetWorkerRun,
) -> tuple[DatasetTaskV1, OutcomeV1, FailureCodeV1 | None] | str:
    task = _normalize_dataset_task(run.task)
    if task is None:
        return "This Dataset Studio task does not publish hardware compatibility reports."

    if run.status not in {"completed", "failed", "cancelled"}:
        return "Only finished runs (completed, cancelled, or failed) can be reported."

    if run.model.lower() in _EXCLUDED_MODELS or not _MODEL_ID_RE.match(run.model):
        return "Offline fallback and custom models are excluded from compatibility reports."

    if run.total < 1 or run.total > 100_000:
        return "Run item count is outside the accepted range (1–100,000)."
    if run.status == "completed":
        if run.processed < 1:
            return "Completed dataset runs must process at least 1 item."
        return (task, "completed", None)

    if run.status == "cancelled":
        min_processed = min(3, run.total)
        if run.processed < min_processed:
            return f"Cancelled runs must process at least {min_processed} item(s) to be included."
        return (task, "stopped", None)

    if run.diagnosis is None:
        return (task, "failed", "unknown")

    diag_code = run.diagnosis.code
    if diag_code in _NON_HARDWARE_FAILURE_REASONS:
        return _NON_HARDWARE_FAILURE_REASONS[diag_code]
    if diag_code == "cuda_oom":
        return (task, "failed", "cuda_oom")
    if diag_code == "system_ram_oom":
        return (task, "failed", "system_ram_oom")
    if diag_code == "missing_cuda":
        return (task, "failed", "missing_cuda")
    if diag_code == "missing_dependency":
        return (task, "failed", "missing_dependency")
    return (task, "failed", "unknown")


def _resolve_dataset_engine(
    task: DatasetTaskV1,
    model: str,
    profile: dict[str, Any],
    os_family: OsFamilyV1,
) -> DatasetEngineV1:
    if task == "upscale":
        return "spandrel"
    if task == "autocrop":
        return "transformers" if model == "florence2" else "onnxruntime"
    if model in {"wd14_swinv2", "wd14_eva02"}:
        return "timm"
    if (
        model in {"qwen25vl3b", "qwen25vl"}
        and profile.get("quantization") == "4bit"
        and os_family == "macos"
    ):
        return "mlx-vlm"
    return "transformers"


def _resolve_dataset_accel_backend(
    engine: DatasetEngineV1,
    gpu_vendor: GpuVendorV1,
    os_family: OsFamilyV1,
    *,
    has_cuda: bool,
    has_rocm: bool,
    has_mps: bool,
) -> DatasetAccelBackendV1:
    if engine == "mlx-vlm":
        return "mlx"
    if engine == "onnxruntime":
        return "coreml" if os_family == "macos" else "cpu"
    if gpu_vendor == "nvidia" and has_cuda:
        return "cuda"
    if gpu_vendor == "amd" and has_rocm and os_family in {"linux", "wsl2"}:
        return "rocm"
    if gpu_vendor == "apple" and has_mps:
        return "mps"
    return "cpu"


def _build_profile(raw: dict[str, Any]) -> DatasetHardwareReportProfile:
    quant = raw.get("quantization")
    prompt_style = raw.get("prompt_style")
    framing = raw.get("framing_preset")
    sampling = raw.get("sampling_strategy")
    aspect = _clean_opt_str(raw.get("aspect"), 32)
    scale = raw.get("scale")
    tile_size = raw.get("tile_size")
    frame_count = raw.get("frame_count")
    return DatasetHardwareReportProfile(
        quantization=quant if quant in _VALID_QUANTS else None,
        prompt_style=prompt_style if prompt_style in _VALID_PROMPT_STYLES else None,
        aspect=aspect,
        framing_preset=framing if framing in _VALID_FRAMING else None,
        scale=int(scale) if isinstance(scale, int) and 1 <= scale <= 8 else None,
        tile_size=int(tile_size)
        if isinstance(tile_size, int) and 64 <= tile_size <= 2048
        else None,
        frame_count=int(frame_count)
        if isinstance(frame_count, int) and 1 <= frame_count <= 64
        else None,
        sampling_strategy=sampling if sampling in _VALID_SAMPLING else None,
    )


def build_dataset_hardware_report_preview(
    run: DatasetWorkerRun,
) -> DatasetHardwareReportPreviewResponse:
    """Assemble and validate an anonymous DatasetHardwareReportV1 preview for a worker run."""
    settings = get_app_settings()
    api_url = settings.hardware_reports_api_url

    eligibility = _check_dataset_eligibility(run)
    if isinstance(eligibility, str):
        return _ineligible(run, api_url, eligibility)
    task, outcome, failure_code = eligibility

    from backend.system.diagnostics.formatting import detect_issue_os_label

    sys_info = collect_system_info()
    gpus = [g.model_dump() for g in sys_info.gpus]
    os_family = _normalize_os_family(
        sys_info.environment.os_name, is_wsl=bool(sys_info.environment.is_wsl)
    )
    os_label = detect_issue_os_label()[:64]
    python_minor = _extract_python_minor(sys_info.environment.python_version)
    ram_total_mb = int(sys_info.memory.total_mb)
    cpu_arch = _normalize_cpu_arch(platform.machine())

    if gpus:
        primary = gpus[0]
        raw_vendor = str(primary.get("vendor") or "cpu").strip().lower()
        gpu_vendor = _normalize_gpu_vendor(raw_vendor)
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
    torch_version = _clean_opt_str(sys_info.environment.torch_version, 48)
    if torch_version and torch_version.lower() == "installed":
        torch_version = None

    engine = _resolve_dataset_engine(task, run.model, run.profile, os_family)
    accel_backend = _resolve_dataset_accel_backend(
        engine,
        gpu_vendor,
        os_family,
        has_cuda=bool(sys_info.environment.torch_cuda_available),
        has_rocm=bool(sys_info.environment.torch_rocm_available),
        has_mps=bool(sys_info.environment.torch_mps_available),
    )

    if os_family == "windows" and accel_backend == "rocm":
        return _ineligible(
            run,
            api_url,
            "Native Windows AMD ROCm is unsupported; run via WSL2 or native Linux.",
        )

    modality: ModalityV1 = "video" if task == "video_caption" else "image"
    duration_sec = (
        max(0, min(604_800, int(run.duration_sec))) if run.duration_sec is not None else None
    )
    avg_items_per_sec: float | None = None
    if duration_sec and duration_sec > 0 and run.processed > 0:
        est = round(run.processed / duration_sec, 3)
        if 0.0 < est <= 10_000.0:
            avg_items_per_sec = est

    dedupe_key = compute_dataset_dedupe_key(run.id, outcome, run.processed)

    try:
        payload = DatasetHardwareReportV1(
            schema_version=1,
            dedupe_key=dedupe_key,
            app_version=_clean_version(APP_VERSION) or "0.1.0",
            run_mode=detect_run_mode("local"),
            task=task,
            model_id=run.model,
            modality=modality,
            engine=engine,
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
            system=DatasetHardwareReportSystem(
                os_family=os_family,
                os_label=os_label,
                accel_backend=accel_backend,
                cuda_version=cuda_version if accel_backend == "cuda" else None,
                rocm_version=rocm_version if accel_backend == "rocm" else None,
                driver_version=driver_version,
                torch_version=torch_version if engine != "onnxruntime" else None,
                python_minor=python_minor,
            ),
            profile=_build_profile(run.profile),
            result=DatasetHardwareReportResult(
                outcome=outcome,
                failure_code=failure_code,
                items_processed=max(0, min(100_000, run.processed)),
                items_total=max(1, min(100_000, run.total)),
                avg_items_per_sec=avg_items_per_sec,
                peak_vram_mb=_positive_bounded_int(run.peak_vram_mb, 2_097_152),
                peak_ram_mb=_positive_bounded_int(run.peak_ram_mb, 4_194_304),
                duration_sec=duration_sec,
            ),
        )
    except ValueError as exc:
        return _ineligible(run, api_url, str(exc))

    encoded = json.dumps(payload.model_dump(mode="json"), separators=(",", ":")).encode("utf-8")
    if len(encoded) > MAX_REPORT_BYTES:
        return _ineligible(
            run,
            api_url,
            f"Report payload exceeded maximum size ({len(encoded)} > {MAX_REPORT_BYTES} bytes).",
        )

    return DatasetHardwareReportPreviewResponse(
        eligible=True,
        ineligible_reason=None,
        already_submitted=run.hw_report_status in {"submitted", "duplicate"},
        report_status=run.hw_report_status,
        report_id=run.hw_report_id,
        submitted_at=run.hw_report_submitted_at,
        api_url=api_url,
        payload=payload,
    )


__all__ = [
    "build_dataset_hardware_report_preview",
    "compute_dataset_dedupe_key",
]
