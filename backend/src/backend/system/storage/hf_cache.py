from __future__ import annotations

import contextlib
import json
import logging
import os
import shutil
import sqlite3
from datetime import UTC, datetime
from pathlib import Path

from backend.db import get_conn
from backend.system.models.disk import (
    _classify_hf_repo_modality,
    _dir_size_bytes,
    _get_indexed_architectures,
    _get_known_model_modalities,
    invalidate_disk_usage_cache,
)
from backend.system.models.settings import get_effective_hf_home
from backend.system.storage.model_usage import (
    collect_active_hf_repos,
    get_model_usage_map,
    resolve_training_hf_repo,
)
from backend.system.storage.schemas import CachedHfModelInfo, StorageCleanupResult

logger = logging.getLogger(__name__)


def _parse_iso_utc(raw: str) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def iter_managed_hf_repo_dirs(hf_home: Path) -> list[tuple[str, Path]]:
    """Return (repo_id, repo_dir) pairs directly inside the active managed HF_HOME cache."""
    if not hf_home.is_dir():
        return []

    scan_roots: list[Path] = []
    hub_dir = hf_home / "hub"
    if hub_dir.is_dir() and not hub_dir.is_symlink():
        scan_roots.append(hub_dir)
    scan_roots.append(hf_home)

    seen_dirs: set[Path] = set()
    results: list[tuple[str, Path]] = []
    for root in scan_roots:
        try:
            with os.scandir(root) as it:
                for entry in it:
                    if not entry.name.startswith("models--"):
                        continue
                    try:
                        if entry.is_symlink() or not entry.is_dir(follow_symlinks=False):
                            continue
                    except OSError:
                        continue
                    repo_dir = Path(entry.path)
                    try:
                        resolved = repo_dir.resolve()
                    except OSError:
                        continue
                    if resolved in seen_dirs or not resolved.is_relative_to(hf_home):
                        continue
                    if resolved == hf_home:
                        continue
                    seen_dirs.add(resolved)
                    repo_id = entry.name[len("models--") :].replace("--", "/", 1)
                    if "/" in repo_id:
                        results.append((repo_id, repo_dir))
        except OSError:
            continue
    return results


def _incomplete_blobs_info(repo_dir: Path) -> tuple[int, list[Path]]:
    """Return (total_bytes, file_paths) for *.incomplete downloads inside a repo's blobs/ dir."""
    blobs_dir = repo_dir / "blobs"
    if not blobs_dir.is_dir() or blobs_dir.is_symlink():
        return 0, []
    total = 0
    files: list[Path] = []
    try:
        with os.scandir(blobs_dir) as it:
            for entry in it:
                if not entry.name.endswith(".incomplete"):
                    continue
                try:
                    if entry.is_symlink() or not entry.is_file(follow_symlinks=False):
                        continue
                    st = entry.stat(follow_symlinks=False)
                except OSError:
                    continue
                total += int(st.st_size)
                files.append(Path(entry.path))
    except OSError:
        return 0, []
    return total, files


def _latest_repo_mtime(repo_dir: Path) -> datetime:
    latest = 0.0
    with contextlib.suppress(OSError):
        latest = max(latest, repo_dir.lstat().st_mtime)
    for sub in ("refs", "snapshots"):
        sub_dir = repo_dir / sub
        if not sub_dir.is_dir() or sub_dir.is_symlink():
            continue
        try:
            latest = max(latest, sub_dir.lstat().st_mtime)
            with os.scandir(sub_dir) as it:
                for entry in it:
                    try:
                        if entry.is_symlink():
                            continue
                        latest = max(latest, entry.stat(follow_symlinks=False).st_mtime)
                    except OSError:
                        continue
        except OSError:
            continue
    if latest <= 0.0:
        return datetime.now(UTC)
    return datetime.fromtimestamp(latest, tz=UTC)


def _count_jobs_by_repo() -> dict[str, int]:
    counts: dict[str, int] = {}
    try:
        with get_conn() as conn:
            rows = conn.execute("SELECT base_model, config_json FROM training_jobs").fetchall()
        for row in rows:
            base_model = str(row["base_model"] or "")
            custom_path: str | None = None
            if base_model == "custom":
                try:
                    cfg = json.loads(str(row["config_json"] or "{}"))
                    raw = cfg.get("custom_model_path")
                    custom_path = str(raw) if isinstance(raw, str) else None
                except ValueError:
                    custom_path = None
            repo = resolve_training_hf_repo(base_model, custom_path)
            if repo:
                key = repo.lower()
                counts[key] = counts.get(key, 0) + 1
    except (sqlite3.Error, OSError) as exc:
        logger.warning("Failed to count training jobs referencing HF repos: %s", exc)
        return counts
    return counts


def scan_managed_hf_models() -> list[CachedHfModelInfo]:
    """List cached Hugging Face model repositories inside the active managed HF_HOME."""
    hf_home = Path(get_effective_hf_home()).resolve()
    repo_dirs = iter_managed_hf_repo_dirs(hf_home)
    if not repo_dirs:
        return []

    usage_map = get_model_usage_map()
    active_repos = collect_active_hf_repos()
    job_counts = _count_jobs_by_repo()
    known_modalities = _get_known_model_modalities()
    indexed_arches = _get_indexed_architectures()
    now = datetime.now(UTC)

    items: list[CachedHfModelInfo] = []
    for repo_id, repo_dir in repo_dirs:
        seen_inodes: set[tuple[int, int]] = set()
        size_bytes = _dir_size_bytes(repo_dir, seen_inodes)
        incomplete_bytes, _ = _incomplete_blobs_info(repo_dir)
        last_mod_dt = _latest_repo_mtime(repo_dir)
        last_mod_iso = last_mod_dt.isoformat()

        key = repo_id.lower()
        usage_entry = usage_map.get(key)
        last_used_at: str | None = None
        use_count = 0
        last_context: str | None = None
        effective_dt = last_mod_dt
        effective_iso = last_mod_iso

        if usage_entry is not None:
            last_used_at, use_count, ctx = usage_entry
            last_context = ctx or None
            parsed_used = _parse_iso_utc(last_used_at)
            if parsed_used is not None:
                effective_dt = parsed_used
                effective_iso = last_used_at

        days_since = max(0, (now - effective_dt).days)
        category = _classify_hf_repo_modality(repo_id, known_modalities, indexed_arches)

        items.append(
            CachedHfModelInfo(
                repo_id=repo_id,
                cache_dir_name=repo_dir.name,
                category=category,
                size_bytes=size_bytes,
                incomplete_bytes=incomplete_bytes,
                last_used_at=last_used_at,
                last_modified_at=last_mod_iso,
                effective_last_used_at=effective_iso,
                days_since_used=days_since,
                use_count=use_count,
                last_context=last_context,
                in_use=key in active_repos,
                referenced_by_jobs=job_counts.get(key, 0),
            )
        )

    items.sort(key=lambda item: (-item.size_bytes, item.repo_id.lower()))
    return items


def delete_managed_hf_models(repo_ids: list[str]) -> StorageCleanupResult:
    """Delete specified model repos strictly inside the active managed HF_HOME cache."""
    hf_home = Path(get_effective_hf_home()).resolve()
    managed_map = {
        repo_id.lower(): (repo_id, repo_dir)
        for repo_id, repo_dir in iter_managed_hf_repo_dirs(hf_home)
    }
    active_repos = collect_active_hf_repos()

    freed_bytes = 0
    deleted_count = 0
    deleted_items: list[str] = []
    skipped_items: list[str] = []
    seen_keys: set[str] = set()

    for raw_id in repo_ids:
        cleaned = (raw_id or "").strip()
        if not cleaned:
            continue
        key = cleaned.lower()
        if key in seen_keys:
            continue
        seen_keys.add(key)

        entry = managed_map.get(key)
        if entry is None:
            skipped_items.append(f"{cleaned}: not found in managed HF cache")
            continue

        canonical_id, repo_dir = entry
        if key in active_repos:
            skipped_items.append(f"{canonical_id}: currently in use by an active task")
            continue

        if repo_dir.is_symlink() or not repo_dir.name.startswith("models--"):
            skipped_items.append(f"{canonical_id}: unsafe cache entry")
            continue

        try:
            resolved_dir = repo_dir.resolve()
        except OSError:
            skipped_items.append(f"{canonical_id}: unable to resolve path")
            continue

        if resolved_dir == hf_home or not resolved_dir.is_relative_to(hf_home):
            skipped_items.append(f"{canonical_id}: outside managed HF cache")
            continue

        seen_inodes: set[tuple[int, int]] = set()
        repo_size = _dir_size_bytes(resolved_dir, seen_inodes)
        try:
            shutil.rmtree(resolved_dir)
        except OSError as exc:
            skipped_items.append(f"{canonical_id}: {exc}")
            continue

        freed_bytes += repo_size
        deleted_count += 1
        deleted_items.append(canonical_id)

        try:
            with get_conn() as conn:
                indexed_rows = conn.execute("SELECT id, path FROM indexed_models").fetchall()
                to_remove: list[str] = []
                for row in indexed_rows:
                    try:
                        p = Path(str(row["path"])).resolve()
                        if p == resolved_dir or p.is_relative_to(resolved_dir):
                            to_remove.append(str(row["id"]))
                    except OSError, ValueError:
                        continue
                if to_remove:
                    conn.executemany(
                        "DELETE FROM indexed_models WHERE id = ?",
                        [(rid,) for rid in to_remove],
                    )
                conn.execute("DELETE FROM model_usage WHERE LOWER(repo_id) = LOWER(?)", (key,))
        except (sqlite3.Error, OSError) as exc:
            logger.warning(
                "Failed to clean DB metadata after deleting HF model %s: %s",
                canonical_id,
                exc,
            )

    if deleted_count > 0:
        invalidate_disk_usage_cache()

    return StorageCleanupResult(
        freed_bytes=freed_bytes,
        deleted_count=deleted_count,
        deleted_items=deleted_items,
        skipped_items=skipped_items,
    )
