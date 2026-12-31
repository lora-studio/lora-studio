from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from backend.runners.compare.schemas import TrainingCheckpoint
from backend.runners.schemas.catalog import (
    _CUSTOM_ARCH_RE,
    _MODEL_ID_RE,
    BaseModelId,
    OptimizerType,
    PrecisionType,
    QuantizationPrecision,
    TrainingEngineKind,
    TrainingPreviewMode,
)
from backend.runners.schemas.diagnostics import TrainingDiagnosis

TrainingJobStatus = Literal["pending", "exporting", "running", "completed", "stopped", "failed"]
TrainingPhase = Literal[
    "exporting",
    "starting",
    "downloading",
    "loading_model",
    "caching",
    "training",
    "sampling",
    "saving",
]
HardwareReportJobStatus = Literal["submitted", "duplicate", "skipped", "failed"]


class TrainingConfig(BaseModel):
    dataset_id: str
    name: str = Field(min_length=1, max_length=120)
    base_model: BaseModelId = "flux-dev"
    custom_model_path: str | None = None
    custom_model_arch: str | None = Field(default=None, max_length=64)
    trigger_word: str = ""
    lora_rank: int = Field(default=16, ge=4, le=128)
    lora_alpha: int = Field(default=16, ge=4, le=128)
    steps: int = Field(default=1000, ge=10, le=50000)
    learning_rate: float = Field(default=1e-4, ge=1e-5, le=1.0)
    batch_size: int = Field(default=1, ge=1, le=16)
    gradient_accumulation: int = Field(default=1, ge=1, le=32)
    resolution: list[int] = Field(default_factory=lambda: [512, 768, 1024])
    optimizer: OptimizerType = "adamw8bit"
    dtype: PrecisionType = "bf16"
    quantize: bool = True
    quantization_precision: QuantizationPrecision = "auto"
    low_vram: bool = True
    gradient_checkpointing: bool = True
    cache_text_embeddings: bool = True
    preview_mode: TrainingPreviewMode = "during"
    checkpoint_count: int | None = Field(default=None, ge=1, le=20)
    sample_every: int = Field(default=250, ge=10, le=10000)
    save_every: int = Field(default=250, ge=10, le=10000)
    sample_prompts: list[str] = Field(
        default_factory=lambda: [
            "studio portrait photo, natural lighting, sharp focus",
            "candid outdoor photograph, golden hour, 85mm lens",
        ]
    )
    seed: int = 42
    video_num_frames: int = Field(default=49, ge=1, le=257)
    video_fps: int = Field(default=16, ge=1, le=60)
    shrink_video_to_frames: bool = True
    video_cache_latents: bool = True
    sample_num_frames: int = Field(default=41, ge=1, le=257)
    sample_fps: int = Field(default=16, ge=1, le=60)
    engine: TrainingEngineKind | None = None
    ai_toolkit_path: str | None = None
    preset_id: str | None = Field(default=None, max_length=64)
    dry_run: bool = False

    @field_validator("base_model")
    @classmethod
    def _validate_base_model(cls, value: str) -> str:
        from backend.runners.catalog.registry import get_base_models

        models = get_base_models()
        if value not in models:
            known = ", ".join(models)
            raise ValueError(f"Unsupported base_model '{value}'. Expected one of: {known}.")
        return value

    @field_validator("custom_model_arch")
    @classmethod
    def _validate_custom_model_arch(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not _CUSTOM_ARCH_RE.match(cleaned):
            raise ValueError(
                "custom_model_arch may only contain letters, digits, underscores, and hyphens."
            )
        return cleaned

    @field_validator("preset_id")
    @classmethod
    def _validate_preset_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not _MODEL_ID_RE.match(cleaned):
            raise ValueError(
                "preset_id may only contain letters, digits, dots, underscores, and hyphens."
            )
        return cleaned


class TrainingMetricPoint(BaseModel):
    step: int
    loss: float
    learning_rate: float | None = None
    steps_per_sec: float | None = None
    timestamp: str


class SampleImage(BaseModel):
    filename: str
    step: int | None = None
    url: str
    media_type: Literal["image", "video"] = "image"
    created_at: str


class TrainingJob(BaseModel):
    id: str
    dataset_id: str
    name: str
    engine: str = "ai-toolkit"
    base_model: str
    status: TrainingJobStatus
    config: TrainingConfig
    yaml_config: str
    work_dir: str
    current_step: int = 0
    total_steps: int = 0
    last_loss: float | None = None
    steps_per_sec: float | None = None
    eta_seconds: int | None = None
    peak_vram_mb: int | None = None
    peak_ram_mb: int | None = None
    hw_report_status: HardwareReportJobStatus | None = None
    hw_report_id: str | None = None
    hw_report_submitted_at: str | None = None
    hw_report_error: str | None = None
    phase: TrainingPhase | None = None
    phase_message: str | None = None
    phase_progress: int | None = None
    has_artifact: bool = False
    artifact_filename: str | None = None
    has_log: bool = False
    error_message: str | None = None
    diagnosis: TrainingDiagnosis | None = None
    metrics: list[TrainingMetricPoint] = Field(default_factory=list)
    samples: list[SampleImage] = Field(default_factory=list)
    checkpoints: list[TrainingCheckpoint] = Field(default_factory=list)
    created_at: str
    started_at: str | None = None
    finished_at: str | None = None
