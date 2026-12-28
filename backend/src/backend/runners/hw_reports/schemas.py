"""Pydantic v2 mirror of the HardwareReportV1 contract for api.lora-studio.rodio.sh."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from backend.runners.schemas import HardwareReportJobStatus

GpuVendorV1 = Literal["nvidia", "amd", "apple", "intel", "cpu"]
OsFamilyV1 = Literal["windows", "linux", "wsl2", "macos"]
AccelBackendV1 = Literal["cuda", "rocm", "mps", "mlx", "cpu"]
EngineV1 = Literal["ai-toolkit", "mflux"]
ModalityV1 = Literal["image", "video"]
OutcomeV1 = Literal["completed", "failed", "stopped"]
FailureCodeV1 = Literal[
    "cuda_oom",
    "system_ram_oom",
    "missing_cuda",
    "missing_dependency",
    "unknown",
]
CpuArchV1 = Literal["x86_64", "arm64", "other"]
RunModeV1 = Literal["desktop", "headless", "remote"]
OptimizerV1 = Literal["adamw8bit", "prodigy", "adamw"]
DtypeV1 = Literal["bf16", "fp16"]
PreviewModeV1 = Literal["during", "post_training", "off"]

_MODEL_ID_PATTERN = r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$"
_DEDUPE_KEY_PATTERN = r"^[a-f0-9]{32,64}$"
_VERSION_PATTERN = r"^[a-zA-Z0-9._+-]{1,40}$"
_ARCH_PATTERN = r"^[a-zA-Z0-9_-]{1,64}$"
_PYTHON_MINOR_PATTERN = r"^\d+\.\d{1,2}$"


class HardwareReportHardware(BaseModel):
    model_config = ConfigDict(extra="forbid")

    gpu_vendor: GpuVendorV1
    gpu_name_raw: str = Field(min_length=1, max_length=160)
    gpu_count: int = Field(ge=1, le=16)
    vram_total_mb: int = Field(ge=0, le=2_097_152)
    gpu_arch: str | None = Field(default=None, min_length=1, max_length=64)
    compute_capability: str | None = Field(default=None, min_length=1, max_length=16)
    supports_bf16: bool
    supports_fp8: bool
    ram_total_gb: int = Field(ge=1, le=4096)
    cpu_arch: CpuArchV1


class HardwareReportSystem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    os_family: OsFamilyV1
    os_label: str = Field(min_length=1, max_length=64)
    accel_backend: AccelBackendV1
    cuda_version: str | None = Field(default=None, min_length=1, max_length=32)
    rocm_version: str | None = Field(default=None, min_length=1, max_length=32)
    driver_version: str | None = Field(default=None, min_length=1, max_length=48)
    torch_version: str | None = Field(default=None, min_length=1, max_length=48)
    python_minor: str | None = Field(default=None, pattern=_PYTHON_MINOR_PATTERN)


class HardwareReportProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resolution: list[int] = Field(min_length=1, max_length=8)
    dtype: DtypeV1
    quantize: bool
    low_vram: bool
    gradient_checkpointing: bool
    cache_text_embeddings: bool
    optimizer: OptimizerV1
    lora_rank: int = Field(ge=4, le=128)
    lora_alpha: int = Field(ge=4, le=128)
    batch_size: int = Field(ge=1, le=16)
    gradient_accumulation: int = Field(ge=1, le=32)
    preview_mode: PreviewModeV1
    video_num_frames: int | None = Field(default=None, ge=1, le=257)
    video_fps: int | None = Field(default=None, ge=1, le=60)

    @model_validator(mode="after")
    def _validate_resolution_bounds(self) -> HardwareReportProfile:
        for res in self.resolution:
            if res < 64 or res > 4096:
                raise ValueError("resolution entries must be between 64 and 4096.")
        return self


class HardwareReportResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    outcome: OutcomeV1
    failure_code: FailureCodeV1 | None = None
    steps_completed: int = Field(ge=0, le=100_000)
    steps_total: int = Field(ge=10, le=100_000)
    avg_steps_per_sec: float | None = Field(default=None, gt=0, le=10_000)
    peak_vram_mb: int | None = Field(default=None, gt=0, le=2_097_152)
    peak_ram_mb: int | None = Field(default=None, gt=0, le=4_194_304)
    duration_sec: int | None = Field(default=None, ge=0, le=604_800)


class HardwareReportV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal[1] = 1
    dedupe_key: str = Field(pattern=_DEDUPE_KEY_PATTERN)
    app_version: str = Field(pattern=_VERSION_PATTERN)
    run_mode: RunModeV1
    model_id: str = Field(pattern=_MODEL_ID_PATTERN)
    model_arch: str = Field(pattern=_ARCH_PATTERN)
    modality: ModalityV1
    preset_id: str | None = Field(default=None, pattern=_MODEL_ID_PATTERN)
    engine: EngineV1
    engine_version: str | None = Field(default=None, pattern=_VERSION_PATTERN)
    hardware: HardwareReportHardware
    system: HardwareReportSystem
    profile: HardwareReportProfile
    result: HardwareReportResult

    @model_validator(mode="after")
    def _validate_contract(self) -> HardwareReportV1:
        if self.model_id.lower() == "custom":
            raise ValueError("Reports for custom models are not accepted.")

        if self.system.os_family == "windows" and self.system.accel_backend == "rocm":
            raise ValueError(
                "Native Windows AMD ROCm is unsupported; use WSL2 (os_family='wsl2') "
                "or native Linux."
            )

        outcome = self.result.outcome
        failure_code = self.result.failure_code
        steps_completed = self.result.steps_completed
        steps_total = self.result.steps_total

        if outcome == "completed":
            min_completed = min(20, steps_total)
            if steps_completed < min_completed:
                raise ValueError(f"Completed runs must reach at least {min_completed} steps.")

        if outcome == "stopped" and steps_completed < 20:
            raise ValueError("Stopped runs must complete at least 20 steps to be included.")

        if outcome != "failed" and failure_code is not None:
            raise ValueError("failure_code must be null unless outcome is 'failed'.")

        return self


class HardwareReportPreviewResponse(BaseModel):
    eligible: bool
    ineligible_reason: str | None = None
    already_submitted: bool = False
    report_status: HardwareReportJobStatus | None = None
    report_id: str | None = None
    submitted_at: str | None = None
    api_url: str
    payload: HardwareReportV1 | None = None


class HardwareReportSubmitResponse(BaseModel):
    status: Literal["accepted", "duplicate", "ineligible", "error"]
    message: str
    report_id: str | None = None
    verified: bool = False
    gpu_slug: str | None = None
    vram_tier: str | None = None
    http_status: int | None = None


__all__ = [
    "AccelBackendV1",
    "CpuArchV1",
    "EngineV1",
    "FailureCodeV1",
    "GpuVendorV1",
    "HardwareReportHardware",
    "HardwareReportPreviewResponse",
    "HardwareReportProfile",
    "HardwareReportResult",
    "HardwareReportSubmitResponse",
    "HardwareReportSystem",
    "HardwareReportV1",
    "ModalityV1",
    "OsFamilyV1",
    "OutcomeV1",
    "RunModeV1",
]
