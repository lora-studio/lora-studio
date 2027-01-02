"""Persistent upscale variant storage, activation, and cleanup helpers."""

from __future__ import annotations

import contextlib
import logging
import shutil
import uuid
from pathlib import Path

from PIL import Image, ImageOps

from backend.config import get_item_variants_dir, get_project_uploads_dir
from backend.dataset.schemas import (
    DatasetItem,
    ItemVariant,
    ItemVariantsResponse,
    VariantPruneResponse,
)
from backend.dataset.service.items import get_item
from backend.dataset.service.media import commit_modified_item_image
from backend.db import get_conn
from backend.path_safety import safe_subpath, validate_safe_segment
from backend.utils import utc_now_iso

logger = logging.getLogger(__name__)


def _find_base_snapshot(dataset_id: str, item_id: str) -> Path | None:
    variants_dir = get_item_variants_dir(dataset_id, item_id, create=False)
    if not variants_dir.is_dir():
        return None
    for candidate in sorted(variants_dir.glob("_base.*")):
        if candidate.is_file():
            return candidate.resolve()
    return None


def _row_to_variant(row: dict, active_variant_id: str | None) -> ItemVariant:
    dataset_id = str(row["dataset_id"])
    item_id = str(row["item_id"])
    variant_id = str(row["id"])
    return ItemVariant(
        id=variant_id,
        dataset_id=dataset_id,
        item_id=item_id,
        kind="upscale",
        model=str(row["model"]),
        scale=int(row["scale"]),
        width=int(row["width"]),
        height=int(row["height"]),
        file_size=int(row["file_size"] or 0),
        elapsed_ms=int(row["elapsed_ms"]) if row["elapsed_ms"] is not None else None,
        image_url=f"/api/datasets/{dataset_id}/items/{item_id}/variants/{variant_id}/image",
        is_active=(variant_id == active_variant_id),
        created_at=str(row["created_at"]),
    )


def _measure_image(path: Path) -> tuple[int, int, int]:
    with Image.open(path) as raw:
        img = ImageOps.exif_transpose(raw)
        width, height = int(img.width), int(img.height)
    return width, height, int(path.stat().st_size)


def _move_or_copy_atomic(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = dest.with_name(f".{dest.stem}.{uuid.uuid4().hex[:8]}.tmp{dest.suffix}")
    try:
        try:
            src.replace(tmp_path)
        except OSError:
            shutil.copy2(src, tmp_path)
            src.unlink(missing_ok=True)
        tmp_path.replace(dest)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def _ensure_base_snapshot(dataset_id: str, item: DatasetItem) -> Path | None:
    base_snap = _find_base_snapshot(dataset_id, item.id)
    if base_snap is not None:
        return base_snap

    if item.original_path and item.active_variant_id is None:
        orig = Path(item.original_path)
        source = Path(item.source_path)
        if orig.is_file() and source.is_file() and source.resolve() != orig.resolve():
            variants_dir = get_item_variants_dir(dataset_id, item.id, create=True)
            suffix = source.suffix or ".png"
            snap_dest = safe_subpath(variants_dir, f"_base{suffix}")
            tmp_snap = snap_dest.with_name(f"._base.{uuid.uuid4().hex[:8]}.tmp{suffix}")
            try:
                shutil.copy2(source, tmp_snap)
                tmp_snap.replace(snap_dest)
            except Exception:
                tmp_snap.unlink(missing_ok=True)
                raise
            return snap_dest.resolve()
    return None


def _cleanup_empty_variants_dir(dataset_id: str, item_id: str) -> None:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM dataset_item_variants "
            "WHERE dataset_id = ? AND item_id = ?",
            (dataset_id, item_id),
        ).fetchone()
    if row is not None and int(row["cnt"]) > 0:
        return
    ds_uploads_root = get_project_uploads_dir(dataset_id, create=False).resolve()
    variants_dir = get_item_variants_dir(dataset_id, item_id, create=False)
    try:
        resolved_dir = variants_dir.resolve()
        if resolved_dir.is_dir() and resolved_dir.is_relative_to(ds_uploads_root):
            shutil.rmtree(resolved_dir, ignore_errors=True)
    except OSError as exc:
        logger.warning("Failed to remove empty variants dir %s: %s", variants_dir, exc)


def resolve_upscale_base_path(dataset_id: str, item: DatasetItem) -> Path:
    """Always resolve the pre-upscale base image for an item.

    Ensures repeated upscale runs (batch or compare) upscale from the original/pre-upscale
    image rather than compounding on top of a previously active upscale variant.
    """
    validate_safe_segment(dataset_id, "dataset_id")
    validate_safe_segment(item.id, "item_id")

    base_snap = _ensure_base_snapshot(dataset_id, item)
    if base_snap is not None:
        return base_snap

    if item.active_variant_id is not None and item.original_path:
        orig = Path(item.original_path)
        if orig.is_file():
            return orig.resolve()

    return Path(item.source_path).resolve()


def save_item_upscale_variant(
    dataset_id: str,
    item_id: str,
    *,
    model: str,
    scale: int,
    rendered_path: Path,
    elapsed_ms: int | None = None,
) -> ItemVariant:
    """Persist an upscale output under ``uploads/variants/{item_id}/`` and index it in SQLite.

    Replaces any prior variant for the same ``(item_id, model, scale)`` so repeated runs of the
    exact same model/scale do not accumulate duplicate files.
    """
    validate_safe_segment(dataset_id, "dataset_id")
    validate_safe_segment(item_id, "item_id")
    validate_safe_segment(model, "model")

    if not rendered_path.is_file():
        raise FileNotFoundError(f"Rendered variant file missing: {rendered_path}")

    variant_id = uuid.uuid4().hex[:12]
    suffix = rendered_path.suffix or ".png"
    variants_dir = get_item_variants_dir(dataset_id, item_id, create=True)
    dest_path = safe_subpath(variants_dir, f"{variant_id}{suffix}")
    _move_or_copy_atomic(rendered_path, dest_path)

    width, height, file_size = _measure_image(dest_path)
    resolved_dest = str(dest_path.resolve())
    now = utc_now_iso()
    old_files: list[Path] = []
    need_refresh = False
    active_after: str | None = None

    with get_conn(immediate=True) as conn:
        item_row = conn.execute(
            "SELECT active_variant_id FROM dataset_items WHERE dataset_id = ? AND id = ?",
            (dataset_id, item_id),
        ).fetchone()
        if item_row is None:
            dest_path.unlink(missing_ok=True)
            raise LookupError("Dataset item not found")

        current_active = (
            str(item_row["active_variant_id"]) if item_row["active_variant_id"] else None
        )
        old_rows = conn.execute(
            """
            SELECT id, file_path FROM dataset_item_variants
            WHERE dataset_id = ? AND item_id = ? AND kind = 'upscale' AND model = ? AND scale = ?
            """,
            (dataset_id, item_id, model, int(scale)),
        ).fetchall()
        old_ids = [str(r["id"]) for r in old_rows]
        old_files = [Path(str(r["file_path"])) for r in old_rows if r["file_path"]]

        conn.execute(
            """
            INSERT INTO dataset_item_variants (
                id, dataset_id, item_id, kind, model, scale,
                file_path, width, height, file_size, elapsed_ms, created_at
            ) VALUES (?, ?, ?, 'upscale', ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                variant_id,
                dataset_id,
                item_id,
                model,
                int(scale),
                resolved_dest,
                width,
                height,
                file_size,
                int(elapsed_ms) if elapsed_ms is not None else None,
                now,
            ),
        )

        if current_active is not None and current_active in old_ids:
            need_refresh = True
            active_after = variant_id
            conn.execute(
                """
                UPDATE dataset_items
                SET source_path = ?, active_variant_id = ?
                WHERE dataset_id = ? AND id = ?
                """,
                (resolved_dest, variant_id, dataset_id, item_id),
            )
        else:
            active_after = current_active

        for old_id in old_ids:
            conn.execute("DELETE FROM dataset_item_variants WHERE id = ?", (old_id,))

    variants_root = variants_dir.resolve()
    for old_path in old_files:
        try:
            resolved_old = old_path.resolve()
            if resolved_old.is_relative_to(variants_root) and resolved_old != dest_path.resolve():
                resolved_old.unlink(missing_ok=True)
        except OSError:
            continue

    if need_refresh:
        existing_item = get_item(dataset_id, item_id)
        backup = (
            Path(existing_item.original_path).resolve()
            if existing_item and existing_item.original_path
            else None
        )
        commit_modified_item_image(
            dataset_id,
            item_id,
            dest_path,
            backup,
            clear_crop=False,
            active_variant_id=variant_id,
        )

    return ItemVariant(
        id=variant_id,
        dataset_id=dataset_id,
        item_id=item_id,
        kind="upscale",
        model=model,
        scale=int(scale),
        width=width,
        height=height,
        file_size=file_size,
        elapsed_ms=int(elapsed_ms) if elapsed_ms is not None else None,
        image_url=f"/api/datasets/{dataset_id}/items/{item_id}/variants/{variant_id}/image",
        is_active=(active_after == variant_id),
        created_at=now,
    )


def list_item_variants(dataset_id: str, item_id: str) -> ItemVariantsResponse:
    validate_safe_segment(dataset_id, "dataset_id")
    validate_safe_segment(item_id, "item_id")
    item = get_item(dataset_id, item_id)
    if item is None:
        raise LookupError("Dataset item not found")

    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT * FROM dataset_item_variants
            WHERE dataset_id = ? AND item_id = ?
            ORDER BY created_at DESC, id DESC
            """,
            (dataset_id, item_id),
        ).fetchall()

    variants: list[ItemVariant] = []
    for row in rows:
        fp = Path(str(row["file_path"]))
        if not fp.is_file():
            continue
        variants.append(_row_to_variant(dict(row), item.active_variant_id))

    orig_w, orig_h, orig_size = item.width, item.height, item.file_size
    orig_url = item.image_url
    base_snap = _find_base_snapshot(dataset_id, item_id)
    if base_snap is not None:
        try:
            orig_w, orig_h, orig_size = _measure_image(base_snap)
            orig_url = f"/api/datasets/{dataset_id}/items/{item_id}/variants/base/image"
        except OSError:
            pass
    elif (
        item.active_variant_id is not None
        and item.has_original_backup
        and item.original_path
        and item.original_url
    ):
        orig_path = Path(item.original_path)
        if orig_path.is_file():
            try:
                orig_w, orig_h, orig_size = _measure_image(orig_path)
                orig_url = item.original_url
            except OSError:
                pass

    return ItemVariantsResponse(
        item_id=item_id,
        active_variant_id=item.active_variant_id,
        original_width=orig_w,
        original_height=orig_h,
        original_file_size=orig_size,
        original_url=orig_url,
        total_size_bytes=sum(v.file_size for v in variants),
        variants=variants,
    )


def resolve_variant_base_image(dataset_id: str, item_id: str) -> Path:
    """Resolve the pre-upscale base image displayed as 'Original' in Upscale Compare."""
    validate_safe_segment(dataset_id, "dataset_id")
    validate_safe_segment(item_id, "item_id")
    item = get_item(dataset_id, item_id)
    if item is None:
        raise LookupError("Dataset item not found")

    variants_root = get_item_variants_dir(dataset_id, item_id, create=False).resolve()
    base_snap = _find_base_snapshot(dataset_id, item_id)
    if base_snap is not None:
        if not base_snap.is_relative_to(variants_root):
            raise ValueError("Base snapshot path escapes item variants directory")
        return base_snap

    if item.active_variant_id is not None and item.original_path:
        orig = Path(item.original_path)
        if orig.is_file():
            return orig.resolve()

    source = Path(item.source_path)
    if source.is_file():
        return source.resolve()
    raise FileNotFoundError("Base image file missing on disk")


def resolve_variant_image(dataset_id: str, item_id: str, variant_id: str) -> Path:
    validate_safe_segment(dataset_id, "dataset_id")
    validate_safe_segment(item_id, "item_id")
    validate_safe_segment(variant_id, "variant_id")

    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT file_path FROM dataset_item_variants
            WHERE dataset_id = ? AND item_id = ? AND id = ?
            """,
            (dataset_id, item_id, variant_id),
        ).fetchone()
    if row is None:
        raise LookupError("Variant not found")

    variants_root = get_item_variants_dir(dataset_id, item_id, create=False).resolve()
    candidate = Path(str(row["file_path"]))
    if not candidate.is_file():
        raise FileNotFoundError("Variant image file missing on disk")
    resolved = candidate.resolve()
    if not resolved.is_relative_to(variants_root):
        raise ValueError("Variant path escapes item variants directory")
    return resolved


def activate_item_variant(dataset_id: str, item_id: str, variant_id: str) -> DatasetItem:
    validate_safe_segment(dataset_id, "dataset_id")
    validate_safe_segment(item_id, "item_id")
    validate_safe_segment(variant_id, "variant_id")

    item = get_item(dataset_id, item_id)
    if item is None:
        raise LookupError("Dataset item not found")

    variant_path = resolve_variant_image(dataset_id, item_id, variant_id)
    old_source = Path(item.source_path).resolve()
    ds_uploads_root = get_project_uploads_dir(dataset_id, create=False).resolve()
    variants_dir = get_item_variants_dir(dataset_id, item_id, create=False).resolve()

    if item.active_variant_id is None and item.original_path:
        _ensure_base_snapshot(dataset_id, item)

    if item.original_path and Path(item.original_path).is_file():
        backup_path = Path(item.original_path).resolve()
    else:
        backup_path = old_source

    updated = commit_modified_item_image(
        dataset_id,
        item_id,
        variant_path,
        backup_path,
        clear_crop=False,
        active_variant_id=variant_id,
    )
    if updated is None:
        raise LookupError("Dataset item not found")

    if (
        old_source != backup_path
        and old_source != variant_path
        and old_source.is_relative_to(ds_uploads_root)
        and not old_source.is_relative_to(variants_dir)
    ):
        with contextlib.suppress(OSError):
            old_source.unlink(missing_ok=True)
    return updated


def activate_item_original(dataset_id: str, item_id: str) -> DatasetItem:
    """Switch the active image back to the pre-upscale base while preserving saved variants."""
    validate_safe_segment(dataset_id, "dataset_id")
    validate_safe_segment(item_id, "item_id")

    item = get_item(dataset_id, item_id)
    if item is None:
        raise LookupError("Dataset item not found")
    if item.active_variant_id is None:
        return item

    base_snap = _find_base_snapshot(dataset_id, item_id)
    if base_snap is not None:
        ds_uploads_root = get_project_uploads_dir(dataset_id).resolve()
        edited_dir = safe_subpath(ds_uploads_root, "edited")
        edited_dir.mkdir(parents=True, exist_ok=True)
        suffix = base_snap.suffix or ".png"
        restored_edited = safe_subpath(edited_dir, f"{item_id}{suffix}")
        tmp_restore = restored_edited.with_name(
            f".{restored_edited.stem}.{uuid.uuid4().hex[:8]}.tmp{suffix}"
        )
        try:
            shutil.copy2(base_snap, tmp_restore)
            tmp_restore.replace(restored_edited)
        except Exception:
            tmp_restore.unlink(missing_ok=True)
            raise
        original_backup = (
            Path(item.original_path).resolve()
            if item.original_path and Path(item.original_path).is_file()
            else None
        )
        updated = commit_modified_item_image(
            dataset_id,
            item_id,
            restored_edited,
            original_backup,
            clear_crop=False,
            active_variant_id=None,
        )
        if updated is None:
            raise LookupError("Dataset item not found")
        return updated

    if not item.original_path or not Path(item.original_path).is_file():
        raise ValueError("Original image backup is not available")

    orig_path = Path(item.original_path).resolve()
    updated = commit_modified_item_image(
        dataset_id,
        item_id,
        orig_path,
        None,
        clear_crop=False,
        active_variant_id=None,
    )
    if updated is None:
        raise LookupError("Dataset item not found")
    return updated


def delete_item_variant(dataset_id: str, item_id: str, variant_id: str) -> DatasetItem:
    validate_safe_segment(dataset_id, "dataset_id")
    validate_safe_segment(item_id, "item_id")
    validate_safe_segment(variant_id, "variant_id")

    item = get_item(dataset_id, item_id)
    if item is None:
        raise LookupError("Dataset item not found")

    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT file_path FROM dataset_item_variants
            WHERE dataset_id = ? AND item_id = ? AND id = ?
            """,
            (dataset_id, item_id, variant_id),
        ).fetchone()
    if row is None:
        raise LookupError("Variant not found")

    if item.active_variant_id == variant_id:
        activate_item_original(dataset_id, item_id)

    with get_conn() as conn:
        conn.execute(
            "DELETE FROM dataset_item_variants WHERE dataset_id = ? AND item_id = ? AND id = ?",
            (dataset_id, item_id, variant_id),
        )
        conn.execute("UPDATE datasets SET updated_at = ? WHERE id = ?", (utc_now_iso(), dataset_id))

    variants_root = get_item_variants_dir(dataset_id, item_id, create=False).resolve()
    raw_path = Path(str(row["file_path"]))
    try:
        resolved = raw_path.resolve()
        if resolved.is_relative_to(variants_root):
            resolved.unlink(missing_ok=True)
    except OSError as exc:
        logger.warning("Failed to remove variant file %s: %s", raw_path, exc)

    _cleanup_empty_variants_dir(dataset_id, item_id)

    updated = get_item(dataset_id, item_id)
    if updated is None:
        raise LookupError("Dataset item not found")
    return updated


def delete_item_variants(dataset_id: str, item_id: str) -> tuple[int, int]:
    """Delete all saved variants (and any ``_base`` snapshot) for an item."""
    validate_safe_segment(dataset_id, "dataset_id")
    validate_safe_segment(item_id, "item_id")

    with get_conn() as conn:
        rows = conn.execute(
            "SELECT file_path, file_size FROM dataset_item_variants "
            "WHERE dataset_id = ? AND item_id = ?",
            (dataset_id, item_id),
        ).fetchall()
        conn.execute(
            "DELETE FROM dataset_item_variants WHERE dataset_id = ? AND item_id = ?",
            (dataset_id, item_id),
        )

    deleted_count = len(rows)
    freed_bytes = sum(int(r["file_size"] or 0) for r in rows)

    ds_uploads_root = get_project_uploads_dir(dataset_id, create=False).resolve()
    variants_dir = get_item_variants_dir(dataset_id, item_id, create=False)
    try:
        resolved_dir = variants_dir.resolve()
        if resolved_dir.is_dir() and resolved_dir.is_relative_to(ds_uploads_root):
            shutil.rmtree(resolved_dir, ignore_errors=True)
    except OSError as exc:
        logger.warning("Failed to remove item variants dir %s: %s", variants_dir, exc)

    return deleted_count, freed_bytes


def prune_inactive_variants(dataset_id: str, item_id: str | None = None) -> VariantPruneResponse:
    """Remove non-active variants for a dataset (or one item), keeping active and original."""
    validate_safe_segment(dataset_id, "dataset_id")
    if item_id is not None:
        validate_safe_segment(item_id, "item_id")

    ds_uploads_root = get_project_uploads_dir(dataset_id, create=False).resolve()
    variants_root = safe_subpath(ds_uploads_root, "variants").resolve()

    query = """
        SELECT v.id, v.item_id, v.file_path, v.file_size
        FROM dataset_item_variants v
        INNER JOIN dataset_items i ON i.id = v.item_id AND i.dataset_id = v.dataset_id
        WHERE v.dataset_id = ? AND v.id != COALESCE(i.active_variant_id, '')
    """
    params: list[object] = [dataset_id]
    if item_id is not None:
        query += " AND v.item_id = ?"
        params.append(item_id)

    with get_conn(immediate=True) as conn:
        rows = conn.execute(query, params).fetchall()
        for row in rows:
            conn.execute("DELETE FROM dataset_item_variants WHERE id = ?", (str(row["id"]),))
        if rows:
            conn.execute(
                "UPDATE datasets SET updated_at = ? WHERE id = ?", (utc_now_iso(), dataset_id)
            )

    deleted_count = 0
    freed_bytes = 0
    affected_item_ids: set[str] = set()
    for row in rows:
        affected_item_ids.add(str(row["item_id"]))
        raw_path = Path(str(row["file_path"]))
        file_size = int(row["file_size"] or 0)
        try:
            resolved = raw_path.resolve()
            if resolved.is_relative_to(variants_root) and resolved.is_file():
                with contextlib.suppress(OSError):
                    file_size = int(resolved.stat().st_size)
                resolved.unlink(missing_ok=True)
        except OSError as exc:
            logger.warning("Failed to unlink pruned variant %s: %s", raw_path, exc)
        deleted_count += 1
        freed_bytes += file_size

    for aid in affected_item_ids:
        _cleanup_empty_variants_dir(dataset_id, aid)

    return VariantPruneResponse(deleted_count=deleted_count, freed_bytes=freed_bytes)
