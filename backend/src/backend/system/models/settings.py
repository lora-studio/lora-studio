from __future__ import annotations

import os
from pathlib import Path

from backend.system.settings_store import read_setting

_KEY_MANAGED_MODELS_DIR = "managed_models_dir"
_KEY_MODELS_AUTO_DISCOVERED = "models_auto_discovered_v2"


def _normalize_path(raw: str | Path) -> str:
    return str(Path(raw).expanduser().resolve())


def get_managed_models_dir() -> str | None:
    raw = (read_setting(_KEY_MANAGED_MODELS_DIR) or "").strip()
    return raw or None


def get_effective_hf_home() -> str:
    managed = get_managed_models_dir()
    if managed:
        return managed
    env_home = (os.environ.get("HF_HOME") or "").strip()
    if env_home:
        return _normalize_path(env_home)
    return str((Path.home() / ".cache" / "huggingface").resolve())
