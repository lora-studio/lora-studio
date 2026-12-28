"""Pydantic v2 mirror of the DatasetHardwareReportV1 contract for api.lora-studio.rodio.sh."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from backend.runners.hw_reports.schemas import (
    FailureCodeV1,
    HardwareReportHardware,
    ModalityV1,
    OsFamilyV1,
    OutcomeV1,
    RunModeV1,
)

DatasetTaskV1 = Literal["autotag", "autocrop", "upscale", "video_caption"]
DatasetEngineV1 = Literal["transformers", "mlx-vlm", "timm", "onnxruntime", "spandrel"]
DatasetAccelBackendV1 = Literal["cuda", "rocm", "mps", "mlx", "coreml", "cpu"]
DatasetQuantizationV1 = Literal["4bit", "bf16", "fp16", "none"]
DatasetPromptStyleV1 = Literal["detailed", "booru_tags", "concise"]
DatasetFramingPresetV1 = Literal["auto", "headshot", "upper_body", "full_body"]
DatasetSamplingStrategyV1 = Literal["uniform", "scene"]

_MODEL_ID_PATTERN = r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$"
_DEDUPE_KEY_PATTERN = r"^[a-f0-9]{32,64}$"
_VERSION_PATTERN = r"^[a-zA-Z0-9._+-]{1,40}$"
_PYTHON_MINOR_PATTERN = r"^\d+\.\d{1,2}$"
_RESERVED_DATASET_MODELS = frozenset({"custom", "heuristic", "lanczos"})


class DatasetHardwareReportSystem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    os_family: OsFamilyV1
    os_label: str = Field(min_length=1, max_length=64)
    accel_backend: DatasetAccelBackendV1
    cuda_version: str | None = Field(default=None, min_length=1, max_length=32)
    rocm_version: str | None = Field(default=None, min_length=1, max_length=32)
    driver_version: str | None = Field(default=None, min_length=1, max_length=48)
    torch_version: str | None = Field(default=None, min_length=1, max_length=48)
    python_minor: str | None = Field(default=None, pattern=_PYTHON_MINOR_PATTERN)


class DatasetHardwareReportProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    quantization: DatasetQuantizationV1 | None = None
    prompt_style: DatasetPromptStyleV1 | None = None
    aspect: str | None = Field(default=None, min_length=1, max_length=32)
    framing_preset: DatasetFramingPresetV1 | None = None
    scale: int | None = Field(default=None, ge=1, le=8)
    tile_size: int | None = Field(default=None, ge=64, le=2048)
    frame_count: int | None = Field(default=None, ge=1, le=64)
    sampling_strategy: DatasetSamplingStrategyV1 | None = None


class DatasetHardwareReportResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    outcome: OutcomeV1
    failure_code: FailureCodeV1 | None = None
    items_processed: int = Field(ge=0, le=100_000)
    items_total: int = Field(ge=1, le=100_000)
    avg_items_per_sec: float | None = Field(default=None, gt=0, le=10_000)
    peak_vram_mb: int | None = Field(default=None, gt=0, le=2_097_152)
    peak_ram_mb: int | None = Field(default=None, gt=0, le=4_194_304)
    duration_sec: int | None = Field(default=None, ge=0, le=604_800)


class DatasetHardwareReportV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal[1] = 1
    dedupe_key: str = Field(pattern=_DEDUPE_KEY_PATTERN)
    app_version: str = Field(pattern=_VERSION_PATTERN)
    run_mode: RunModeV1
    task: DatasetTaskV1
    model_id: str = Field(pattern=_MODEL_ID_PATTERN)
    modality: ModalityV1
    engine: DatasetEngineV1
    hardware: HardwareReportHardware
    system: DatasetHardwareReportSystem
    profile: DatasetHardwareReportProfile
    result: DatasetHardwareReportResult

    @model_validator(mode="after")
    def _validate_contract(self) -> DatasetHardwareReportV1:
        if self.model_id.lower() in _RESERVED_DATASET_MODELS:
            raise ValueError("Reports for custom, heuristic, or lanczos models are not accepted.")

        if self.system.os_family == "windows" and self.system.accel_backend == "rocm":
            raise ValueError(
                "Native Windows AMD ROCm is unsupported; use WSL2 (os_family='wsl2') "
                "or native Linux."
            )

        outcome = self.result.outcome
        failure_code = self.result.failure_code
        items_processed = self.result.items_processed
        items_total = self.result.items_total

        if outcome == "completed" and items_processed < 1:
            raise ValueError("Completed dataset runs must process at least 1 item.")

        if outcome == "stopped":
            min_processed = min(3, items_total)
            if items_processed < min_processed:
                raise ValueError(
                    f"Stopped dataset runs must process at least {min_processed} item(s)."
                )

        if outcome != "failed" and failure_code is not None:
            raise ValueError("failure_code must be null unless outcome is 'failed'.")

        return self


class DatasetHardwareReportPreviewResponse(BaseModel):
    eligible: bool
    ineligible_reason: str | None = None
    already_submitted: bool = False
    report_status: str | None = None
    report_id: str | None = None
    submitted_at: str | None = None
    api_url: str
    payload: DatasetHardwareReportV1 | None = None


__all__ = [
    "DatasetAccelBackendV1",
    "DatasetEngineV1",
    "DatasetHardwareReportPreviewResponse",
    "DatasetHardwareReportProfile",
    "DatasetHardwareReportResult",
    "DatasetHardwareReportSystem",
    "DatasetHardwareReportV1",
    "DatasetTaskV1",
]
