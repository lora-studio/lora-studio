"""Build and validate anonymous DatasetHardwareReportV1 payloads for Dataset Studio runs."""

from __future__ import annotations

import hashlib
import json
import platform
from typing import TYPE_CHECKING, Any

from backend.config import APP_VERSION
from backend.runners.catalog.registry import get_dataset_models
from backend.runners.hw_reports.common import (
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
    ModalityV1,
    OsFamilyV1,
    OutcomeV1,
)
from backend.system.profiler import collect_system_info
from backend.system.settings import get_app_settings

if TYPE_CHECKING:
    from backend.dataset.workers.worker_runs import DatasetWorkerRun

_EXCLUDED_MODELS = frozenset({"heuristic", "lanczos", "custom"})
_NON_HARDWARE_FAILURE_REASONS: dict[str, str] = {
    **COMMON_NON_HARDWARE_FAILURE_REASONS,
    "dataset_error": "Failed because of a dataset image error.",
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


def _check_dataset_eligibility(
    run: DatasetWorkerRun,
) -> tuple[DatasetTaskV1, OutcomeV1, FailureCodeV1 | None] | str:
    task = _normalize_dataset_task(run.task)
    if task is None:
        return "This Dataset Studio task does not publish hardware compatibility reports."

    if run.status not in {"completed", "failed", "cancelled"}:
        return "Only finished runs (completed, cancelled, or failed) can be reported."

    if run.model.lower() in _EXCLUDED_MODELS or not MODEL_ID_RE.match(run.model):
        return "Offline fallback and custom models are excluded from compatibility reports."

    ds_spec = get_dataset_models().get(run.model)
    if ds_spec is not None and ds_spec.offline:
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
    return (task, "failed", map_hardware_failure_code(diag_code))


def _resolve_dataset_engine(
    task: DatasetTaskV1,
    model: str,
    profile: dict[str, Any],
    os_family: OsFamilyV1,
) -> DatasetEngineV1:
    spec = get_dataset_models().get(model)
    if spec is not None and spec.engines:
        if (
            "mlx-vlm" in spec.engines
            and profile.get("quantization") == "4bit"
            and os_family == "macos"
        ):
            return "mlx-vlm"
        non_mlx = next((eng for eng in spec.engines if eng != "mlx-vlm"), None)
        if non_mlx is not None:
            return non_mlx
        return spec.engines[0]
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
    aspect = clean_opt_str(raw.get("aspect"), 32)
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
    os_family = normalize_os_family(
        sys_info.environment.os_name, is_wsl=bool(sys_info.environment.is_wsl)
    )
    os_label = detect_issue_os_label()[:64]
    python_minor = extract_python_minor(sys_info.environment.python_version)
    ram_total_mb = int(sys_info.memory.total_mb)
    cpu_arch = normalize_cpu_arch(platform.machine())

    hw = normalize_hardware_snapshot(
        gpus,
        ram_total_mb=ram_total_mb,
        raw_torch=sys_info.environment.torch_version,
        cpu_arch=cpu_arch,
    )

    engine = _resolve_dataset_engine(task, run.model, run.profile, os_family)
    accel_backend = _resolve_dataset_accel_backend(
        engine,
        hw.hardware.gpu_vendor,
        os_family,
        has_cuda=bool(sys_info.environment.torch_cuda_available),
        has_rocm=bool(sys_info.environment.torch_rocm_available),
        has_mps=bool(sys_info.environment.torch_mps_available),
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
            app_version=clean_version(APP_VERSION) or "0.1.0",
            run_mode=detect_run_mode("local"),
            task=task,
            model_id=run.model,
            modality=modality,
            engine=engine,
            hardware=hw.hardware,
            system=DatasetHardwareReportSystem(
                os_family=os_family,
                os_label=os_label,
                accel_backend=accel_backend,
                cuda_version=hw.cuda_version if accel_backend == "cuda" else None,
                rocm_version=hw.rocm_version if accel_backend == "rocm" else None,
                driver_version=hw.driver_version,
                torch_version=hw.torch_version if engine != "onnxruntime" else None,
                python_minor=python_minor,
            ),
            profile=_build_profile(run.profile),
            result=DatasetHardwareReportResult(
                outcome=outcome,
                failure_code=failure_code,
                items_processed=max(0, min(100_000, run.processed)),
                items_total=max(1, min(100_000, run.total)),
                avg_items_per_sec=avg_items_per_sec,
                peak_vram_mb=positive_bounded_int(run.peak_vram_mb, 2_097_152),
                peak_ram_mb=positive_bounded_int(run.peak_ram_mb, 4_194_304),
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
