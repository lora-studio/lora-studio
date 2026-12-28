"""Declarative base-model catalog, presets, and remote catalog synchronization."""

from __future__ import annotations

from backend.runners.catalog.presets import build_training_presets
from backend.runners.catalog.registry import (
    BASE_MODELS,
    get_base_models,
    get_community_presets,
    invalidate_base_models_cache,
    resolve_toolkit_template,
)
from backend.runners.catalog.registry_sync import (
    delete_custom_catalog_pack,
    get_catalog_status,
    import_custom_catalog_pack,
    sync_remote_catalog,
)

__all__ = [
    "BASE_MODELS",
    "build_training_presets",
    "delete_custom_catalog_pack",
    "get_base_models",
    "get_catalog_status",
    "get_community_presets",
    "import_custom_catalog_pack",
    "invalidate_base_models_cache",
    "resolve_toolkit_template",
    "sync_remote_catalog",
]
