from __future__ import annotations

import contextlib
import json
import logging
import re
import threading
import urllib.error
import urllib.request
from datetime import UTC, datetime
from typing import Any

from backend.config import get_catalog_dir, get_custom_catalog_dir
from backend.path_safety import safe_subpath, validate_safe_segment
from backend.runners.catalog.registry import (
    REMOTE_INDEX_FILENAME,
    REMOTE_META_FILENAME,
    SUPPORTED_CATALOG_SCHEMA_VERSION,
    _check_schema_version,
    _load_json_file,
    _parse_dataset_models_payload,
    _parse_models_payload,
    _parse_presets_payload,
    get_base_models,
    get_community_presets,
    get_dataset_models,
    invalidate_base_models_cache,
    load_layered_catalog_stats,
)
from backend.runners.schemas import (
    CatalogCustomImportResponse,
    CatalogCustomPackInfo,
    CatalogStatusResponse,
    CatalogSyncResponse,
)
from backend.system.settings import get_app_settings, validate_registry_url
from backend.utils import atomic_write_json, utc_now_iso

logger = logging.getLogger(__name__)

_MAX_REMOTE_INDEX_BYTES = 5 * 1024 * 1024
_SYNC_LOCK = threading.Lock()
_CUSTOM_PACK_STEM_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$")
_RESERVED_WINDOWS_NAMES = frozenset(
    {
        "CON",
        "PRN",
        "AUX",
        "NUL",
        *(f"COM{i}" for i in range(1, 10)),
        *(f"LPT{i}" for i in range(1, 10)),
    }
)


def _read_remote_meta() -> dict[str, Any]:
    meta_path = get_catalog_dir() / REMOTE_META_FILENAME
    if not meta_path.is_file():
        return {}
    try:
        data = json.loads(meta_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except OSError, json.JSONDecodeError:
        return {}


def _write_remote_meta(meta: dict[str, Any]) -> None:
    meta_path = get_catalog_dir() / REMOTE_META_FILENAME
    atomic_write_json(meta_path, meta)


def _list_custom_packs() -> list[CatalogCustomPackInfo]:
    custom_dir = get_custom_catalog_dir()
    if not custom_dir.is_dir():
        return []
    packs: list[CatalogCustomPackInfo] = []
    for path in sorted(custom_dir.glob("*.json")):
        payload = _load_json_file(path)
        model_ids: list[str] = []
        preset_ids: list[str] = []
        dataset_model_ids: list[str] = []
        if payload is not None:
            valid_models, _ = _parse_models_payload(payload, f"custom/{path.name}")
            valid_presets, _ = _parse_presets_payload(payload, f"custom/{path.name}")
            valid_ds_models, _ = _parse_dataset_models_payload(payload, f"custom/{path.name}")
            model_ids = list(valid_models.keys())
            preset_ids = list(valid_presets.keys())
            dataset_model_ids = list(valid_ds_models.keys())
        try:
            updated_at = datetime.fromtimestamp(path.stat().st_mtime, tz=UTC).isoformat()
        except OSError:
            updated_at = utc_now_iso()
        packs.append(
            CatalogCustomPackInfo(
                filename=path.name,
                model_ids=model_ids,
                model_count=len(model_ids),
                preset_ids=preset_ids,
                preset_count=len(preset_ids),
                dataset_model_ids=dataset_model_ids,
                dataset_model_count=len(dataset_model_ids),
                updated_at=updated_at,
            )
        )
    return packs


def _validate_custom_pack_filename(raw_name: str) -> str:
    cleaned = raw_name.strip()
    if not cleaned:
        raise ValueError("Custom pack filename cannot be empty.")
    if not cleaned.lower().endswith(".json"):
        cleaned = f"{cleaned}.json"
    stem = cleaned[:-5]
    safe_stem = validate_safe_segment(stem, "filename")
    if ".." in safe_stem or not _CUSTOM_PACK_STEM_RE.match(safe_stem):
        raise ValueError(f"Invalid filename: {raw_name!r}")
    if safe_stem.split(".", 1)[0].upper() in _RESERVED_WINDOWS_NAMES:
        raise ValueError(f"Reserved Windows filename is not allowed: {raw_name!r}")
    safe_name = f"{safe_stem}.json"
    validate_safe_segment(safe_name, "filename")
    return safe_name


def import_custom_catalog_pack(filename: str, content: str) -> CatalogCustomImportResponse:
    """Validate and save a local drop-in custom model JSON pack."""
    safe_name = _validate_custom_pack_filename(filename)
    try:
        payload = json.loads(content)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON: {exc.msg}.") from exc

    if isinstance(payload, dict) and not _check_schema_version(
        payload.get("schema_version"), f"custom/{safe_name}"
    ):
        raise ValueError(
            "JSON pack requires a newer schema_version than this version of LoRA Studio supports."
        )

    valid_models, skipped_models = _parse_models_payload(payload, f"custom/{safe_name}")
    valid_presets, skipped_presets = _parse_presets_payload(payload, f"custom/{safe_name}")
    valid_ds_models, skipped_ds_models = _parse_dataset_models_payload(
        payload, f"custom/{safe_name}"
    )
    if not valid_models and not valid_presets and not valid_ds_models:
        raise ValueError(
            "JSON file contains no valid model, preset, or dataset tool model definitions "
            "for this app version."
        )

    target_path = safe_subpath(get_custom_catalog_dir(), safe_name)
    atomic_write_json(target_path, payload)
    invalidate_base_models_cache()
    merged_models = get_base_models(force_reload=True)
    merged_presets = get_community_presets(force_reload=True)
    merged_ds_models = get_dataset_models(force_reload=True)
    return CatalogCustomImportResponse(
        filename=safe_name,
        imported_models=len(valid_models),
        skipped_models=skipped_models,
        model_ids=list(valid_models.keys()),
        total_models=len(merged_models),
        imported_presets=len(valid_presets),
        skipped_presets=skipped_presets,
        preset_ids=list(valid_presets.keys()),
        total_presets=len(merged_presets),
        imported_dataset_models=len(valid_ds_models),
        skipped_dataset_models=skipped_ds_models,
        dataset_model_ids=list(valid_ds_models.keys()),
        total_dataset_models=len(merged_ds_models),
    )


def delete_custom_catalog_pack(filename: str) -> CatalogStatusResponse | None:
    """Remove a local custom model JSON pack if it exists."""
    safe_name = _validate_custom_pack_filename(filename)
    target_path = safe_subpath(get_custom_catalog_dir(), safe_name)
    if not target_path.is_file():
        return None
    target_path.unlink()
    invalidate_base_models_cache()
    return get_catalog_status()


def get_catalog_status() -> CatalogStatusResponse:
    """Return status and layer counts for the declarative model catalog."""
    settings = get_app_settings()
    stats = load_layered_catalog_stats()
    meta = _read_remote_meta()
    etag = meta.get("etag")
    last_synced_at = meta.get("last_synced_at")
    return CatalogStatusResponse(
        schema_version=SUPPORTED_CATALOG_SCHEMA_VERSION,
        registry_url=settings.model_registry_url,
        sync_enabled=settings.model_registry_sync_enabled,
        bundled_count=stats.bundled_count,
        remote_count=stats.remote_count,
        custom_count=stats.custom_count,
        total_count=stats.total_count,
        remote_presets_count=stats.remote_presets_count,
        custom_presets_count=stats.custom_presets_count,
        total_presets_count=stats.total_presets_count,
        bundled_dataset_models_count=stats.bundled_dataset_models_count,
        remote_dataset_models_count=stats.remote_dataset_models_count,
        custom_dataset_models_count=stats.custom_dataset_models_count,
        total_dataset_models_count=stats.total_dataset_models_count,
        custom_dir=str(get_custom_catalog_dir()),
        custom_packs=_list_custom_packs(),
        etag=etag if isinstance(etag, str) and etag else None,
        last_synced_at=last_synced_at
        if isinstance(last_synced_at, str) and last_synced_at
        else None,
    )


def sync_remote_catalog(
    url_override: str | None = None,
    *,
    timeout: float = 10.0,
) -> CatalogSyncResponse:
    """Fetch and cache the remote model registry index with ETag and offline fallback."""
    with _SYNC_LOCK:
        return _sync_remote_catalog_locked(url_override=url_override, timeout=timeout)


def _sync_remote_catalog_locked(
    url_override: str | None = None,
    *,
    timeout: float = 10.0,
) -> CatalogSyncResponse:
    settings = get_app_settings()
    if not settings.model_registry_sync_enabled and url_override is None:
        stats = load_layered_catalog_stats()
        meta = _read_remote_meta()
        return CatalogSyncResponse(
            status="disabled",
            message="Remote model catalog sync is disabled in settings.",
            registry_url=settings.model_registry_url,
            etag=meta.get("etag") if isinstance(meta.get("etag"), str) else None,
            total_models=stats.total_count,
            total_presets=stats.total_presets_count,
            total_dataset_models=stats.total_dataset_models_count,
            last_synced_at=(
                meta.get("last_synced_at") if isinstance(meta.get("last_synced_at"), str) else None
            ),
        )

    target_url = validate_registry_url(
        url_override if url_override is not None else settings.model_registry_url
    )
    catalog_dir = get_catalog_dir()
    remote_index_path = catalog_dir / REMOTE_INDEX_FILENAME
    meta = _read_remote_meta()

    headers = {
        "Accept": "application/json",
        "User-Agent": "LoRA-Studio",
    }
    cached_etag = meta.get("etag")
    if (
        remote_index_path.is_file()
        and isinstance(cached_etag, str)
        and cached_etag
        and meta.get("url") == target_url
    ):
        headers["If-None-Match"] = cached_etag

    req = urllib.request.Request(target_url, headers=headers, method="GET")
    now = utc_now_iso()

    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw_bytes = resp.read(_MAX_REMOTE_INDEX_BYTES + 1)
            new_etag = resp.headers.get("ETag")
    except urllib.error.HTTPError as exc:
        if exc.code == 304:
            meta["last_synced_at"] = now
            meta["url"] = target_url
            with contextlib.suppress(OSError):
                _write_remote_meta(meta)
            stats = load_layered_catalog_stats()
            return CatalogSyncResponse(
                status="not_modified",
                message="Model catalog is already up to date.",
                registry_url=target_url,
                etag=cached_etag if isinstance(cached_etag, str) else None,
                synced_models=stats.remote_count,
                total_models=stats.total_count,
                synced_presets=stats.remote_presets_count,
                total_presets=stats.total_presets_count,
                synced_dataset_models=stats.remote_dataset_models_count,
                total_dataset_models=stats.total_dataset_models_count,
                last_synced_at=now,
            )
        logger.warning("Remote catalog sync failed (HTTP %d) for %s.", exc.code, target_url)
        stats = load_layered_catalog_stats()
        return CatalogSyncResponse(
            status="offline_fallback",
            message=(
                f"Could not sync remote catalog (HTTP {exc.code}); using cached/bundled models."
            ),
            registry_url=target_url,
            etag=cached_etag if isinstance(cached_etag, str) else None,
            total_models=stats.total_count,
            total_presets=stats.total_presets_count,
            total_dataset_models=stats.total_dataset_models_count,
            last_synced_at=(
                meta.get("last_synced_at") if isinstance(meta.get("last_synced_at"), str) else None
            ),
        )
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        logger.warning("Remote catalog sync failed for %s: %s", target_url, exc)
        stats = load_layered_catalog_stats()
        return CatalogSyncResponse(
            status="offline_fallback",
            message="Remote catalog is unreachable; using cached/bundled models.",
            registry_url=target_url,
            etag=cached_etag if isinstance(cached_etag, str) else None,
            total_models=stats.total_count,
            total_presets=stats.total_presets_count,
            total_dataset_models=stats.total_dataset_models_count,
            last_synced_at=(
                meta.get("last_synced_at") if isinstance(meta.get("last_synced_at"), str) else None
            ),
        )

    if len(raw_bytes) > _MAX_REMOTE_INDEX_BYTES:
        logger.warning("Remote catalog at %s exceeded max size of 5 MiB.", target_url)
        stats = load_layered_catalog_stats()
        return CatalogSyncResponse(
            status="offline_fallback",
            message="Remote catalog exceeded maximum allowed size; using cached/bundled models.",
            registry_url=target_url,
            etag=cached_etag if isinstance(cached_etag, str) else None,
            total_models=stats.total_count,
            total_presets=stats.total_presets_count,
            total_dataset_models=stats.total_dataset_models_count,
            last_synced_at=(
                meta.get("last_synced_at") if isinstance(meta.get("last_synced_at"), str) else None
            ),
        )

    try:
        payload = json.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        logger.warning("Remote catalog at %s returned invalid JSON: %s", target_url, exc)
        stats = load_layered_catalog_stats()
        return CatalogSyncResponse(
            status="offline_fallback",
            message="Remote catalog returned invalid JSON; using cached/bundled models.",
            registry_url=target_url,
            etag=cached_etag if isinstance(cached_etag, str) else None,
            total_models=stats.total_count,
            total_presets=stats.total_presets_count,
            total_dataset_models=stats.total_dataset_models_count,
            last_synced_at=(
                meta.get("last_synced_at") if isinstance(meta.get("last_synced_at"), str) else None
            ),
        )

    if isinstance(payload, dict) and not _check_schema_version(
        payload.get("schema_version"), target_url
    ):
        stats = load_layered_catalog_stats()
        return CatalogSyncResponse(
            status="offline_fallback",
            message=(
                "Remote catalog uses a newer schema version than this app supports; "
                "using cached/bundled models."
            ),
            registry_url=target_url,
            etag=cached_etag if isinstance(cached_etag, str) else None,
            total_models=stats.total_count,
            total_presets=stats.total_presets_count,
            total_dataset_models=stats.total_dataset_models_count,
            last_synced_at=(
                meta.get("last_synced_at") if isinstance(meta.get("last_synced_at"), str) else None
            ),
        )

    valid_models, skipped_models = _parse_models_payload(payload, target_url)
    valid_presets, skipped_presets = _parse_presets_payload(payload, target_url)
    valid_ds_models, skipped_ds_models = _parse_dataset_models_payload(payload, target_url)
    atomic_write_json(remote_index_path, payload)
    _write_remote_meta(
        {
            "url": target_url,
            "etag": new_etag.strip() if isinstance(new_etag, str) and new_etag.strip() else None,
            "last_synced_at": now,
            "synced_models": len(valid_models),
            "skipped_models": skipped_models,
            "synced_presets": len(valid_presets),
            "skipped_presets": skipped_presets,
            "synced_dataset_models": len(valid_ds_models),
            "skipped_dataset_models": skipped_ds_models,
        }
    )
    invalidate_base_models_cache()
    merged_models = get_base_models(force_reload=True)
    merged_presets = get_community_presets(force_reload=True)
    merged_ds_models = get_dataset_models(force_reload=True)
    skipped_total = skipped_models + skipped_presets + skipped_ds_models
    suffix = f" ({skipped_total} skipped)." if skipped_total else "."
    return CatalogSyncResponse(
        status="updated",
        message=(
            f"Synced {len(valid_models)} models, {len(valid_presets)} presets, "
            f"and {len(valid_ds_models)} dataset tool models from remote catalog{suffix}"
        ),
        registry_url=target_url,
        etag=new_etag.strip() if isinstance(new_etag, str) and new_etag.strip() else None,
        synced_models=len(valid_models),
        skipped_models=skipped_models,
        total_models=len(merged_models),
        synced_presets=len(valid_presets),
        skipped_presets=skipped_presets,
        total_presets=len(merged_presets),
        synced_dataset_models=len(valid_ds_models),
        skipped_dataset_models=skipped_ds_models,
        total_dataset_models=len(merged_ds_models),
        last_synced_at=now,
    )


def run_startup_catalog_sync(
    cancel_event: threading.Event | None = None,
) -> CatalogSyncResponse | None:
    """Warm local catalog layers in memory and sync remote index on app startup."""
    try:
        get_base_models()
        get_community_presets()
        get_dataset_models()
        if cancel_event is not None and cancel_event.is_set():
            return None
        return sync_remote_catalog(timeout=8.0)
    except Exception as exc:
        logger.warning("Startup model catalog sync failed: %s", exc)
        return None
