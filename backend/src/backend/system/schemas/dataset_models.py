from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

_DATASET_MODEL_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")
_DATASET_GROUP_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
_HF_REPO_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*$")

DatasetModelModality = Literal["image", "video", "both"]
DatasetModelTask = Literal["autotag", "video_caption", "autocrop", "upscale"]
DatasetModelEngine = Literal["transformers", "mlx-vlm", "timm", "onnxruntime", "spandrel"]
DatasetModelDriver = Literal[
    "qwen25vl",
    "florence2",
    "joycaption",
    "wd14",
    "yolo",
    "spandrel",
    "heuristic",
    "lanczos",
]
DatasetModelChipTone = Literal["primary", "emerald", "sky", "amber", "neutral"]


def _validate_safe_hf_repo(value: str, field_name: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        return ""
    if ".." in cleaned or ":" in cleaned or "\\" in cleaned or not _HF_REPO_ID_RE.match(cleaned):
        raise ValueError(f"Invalid {field_name} {value!r} (expected safe 'org/repo').")
    return cleaned


class DatasetModelChip(BaseModel):
    model_config = ConfigDict(extra="ignore")

    label: str = Field(min_length=1, max_length=24)
    tone: DatasetModelChipTone = "neutral"


class DatasetModelRuntime(BaseModel):
    model_config = ConfigDict(extra="ignore")

    driver: DatasetModelDriver | None = None
    mlx_hf_repo: str | None = Field(default=None, max_length=200)
    supports_4bit: bool | None = None
    min_vram_fp16_gb: float | None = Field(default=None, ge=0, le=512)
    tile_size: int | None = Field(default=None, ge=64, le=2048)
    overlap: int | None = Field(default=None, ge=0, le=256)
    bbox_kind: Literal["face", "person"] | None = None

    @field_validator("mlx_hf_repo")
    @classmethod
    def _validate_mlx_repo(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = _validate_safe_hf_repo(value, "runtime.mlx_hf_repo")
        return cleaned or None


class DatasetModelOption(BaseModel):
    model_config = ConfigDict(extra="ignore")

    schema_version: int = Field(default=1, ge=1)
    id: str
    name: str = Field(min_length=1, max_length=120)
    hf_repo: str = Field(default="", max_length=200)
    filename: str | None = Field(default=None, max_length=200)
    tasks: list[DatasetModelTask] = Field(min_length=1)
    engines: list[DatasetModelEngine] = Field(default_factory=list)
    modality: DatasetModelModality = "image"
    group: str = "vlm"
    min_vram_gb: int = Field(default=0, ge=0, le=512)
    approx_size_gb: float = Field(default=0.0, ge=0)
    gated: bool = False
    offline: bool = False
    description: str = Field(min_length=1, max_length=600)
    chips: list[DatasetModelChip] = Field(default_factory=list, max_length=4)
    runtime: DatasetModelRuntime = Field(default_factory=DatasetModelRuntime)

    @field_validator("id")
    @classmethod
    def _validate_dataset_model_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not _DATASET_MODEL_ID_RE.match(cleaned):
            raise ValueError(
                "Dataset model id may only contain letters, digits, dots, underscores, and hyphens."
            )
        return cleaned

    @field_validator("group")
    @classmethod
    def _validate_dataset_model_group(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not _DATASET_GROUP_RE.match(cleaned):
            raise ValueError(
                "Dataset model group may only contain lowercase letters, digits, underscores, "
                "and hyphens."
            )
        return cleaned

    @field_validator("hf_repo")
    @classmethod
    def _validate_dataset_model_repo(cls, value: str) -> str:
        return _validate_safe_hf_repo(value, "hf_repo")

    @field_validator("filename")
    @classmethod
    def _validate_dataset_model_filename(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if ".." in cleaned or ":" in cleaned or "\\" in cleaned:
            raise ValueError(f"Unsafe filename: {value!r}")
        return cleaned

    @model_validator(mode="after")
    def _validate_repo_required(self) -> DatasetModelOption:
        if not self.offline and not self.hf_repo:
            raise ValueError("Non-offline dataset models must specify a valid 'hf_repo'.")
        return self

    def resolved_driver(self) -> DatasetModelDriver | None:
        """Resolve the execution driver, inferring cleanly for legacy remote manifests."""
        if self.runtime.driver is not None:
            return self.runtime.driver
        if self.offline:
            if self.id == "lanczos":
                return "lanczos"
            if self.id == "heuristic":
                return "heuristic"
            return None
        engines = set(self.engines)
        if "spandrel" in engines:
            return "spandrel"
        if "onnxruntime" in engines:
            return "yolo"
        if "timm" in engines:
            return "wd14"
        lowered = f"{self.id} {self.hf_repo}".lower()
        if "florence" in lowered:
            return "florence2"
        if "joycaption" in lowered:
            return "joycaption"
        if "qwen" in lowered:
            return "qwen25vl"
        return None
