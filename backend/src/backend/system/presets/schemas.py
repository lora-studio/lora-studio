from __future__ import annotations

import json
import re
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

PresetScope = Literal["autotag", "video_caption", "autocrop", "upscale", "training"]

PRESET_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")
_MAX_CONFIG_JSON_BYTES = 32_768


def _validate_non_blank_name(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Preset name cannot be empty.")
    return cleaned


def _validate_config_size(value: dict[str, Any]) -> dict[str, Any]:
    encoded = json.dumps(value, ensure_ascii=False).encode("utf-8")
    if len(encoded) > _MAX_CONFIG_JSON_BYTES:
        raise ValueError(f"Preset config exceeds maximum size ({_MAX_CONFIG_JSON_BYTES} bytes).")
    return value


class UserPreset(BaseModel):
    id: str
    scope: PresetScope
    name: str
    description: str = ""
    is_builtin_override: bool = False
    config: dict[str, Any] = Field(default_factory=dict)
    created_at: str
    updated_at: str


class UserPresetCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=300)
    config: dict[str, Any] = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        return _validate_non_blank_name(value)

    @field_validator("description")
    @classmethod
    def _clean_description(cls, value: str) -> str:
        return value.strip()

    @field_validator("config")
    @classmethod
    def _check_config(cls, value: dict[str, Any]) -> dict[str, Any]:
        return _validate_config_size(value)


class UserPresetUpsert(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=300)
    is_builtin_override: bool = False
    config: dict[str, Any] = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        return _validate_non_blank_name(value)

    @field_validator("description")
    @classmethod
    def _clean_description(cls, value: str) -> str:
        return value.strip()

    @field_validator("config")
    @classmethod
    def _check_config(cls, value: dict[str, Any]) -> dict[str, Any]:
        return _validate_config_size(value)


class UserPresetUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=300)
    config: dict[str, Any] | None = None

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_non_blank_name(value)

    @field_validator("description")
    @classmethod
    def _clean_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip()

    @field_validator("config")
    @classmethod
    def _check_config(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        if value is None:
            return None
        return _validate_config_size(value)


class UserPresetListResponse(BaseModel):
    presets: list[UserPreset] = Field(default_factory=list)
