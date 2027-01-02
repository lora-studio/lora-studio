from __future__ import annotations

import shutil
import uuid
from pathlib import Path

from PIL import Image, ImageOps

from backend.config import get_item_variants_dir, get_project_uploads_dir
from backend.dataset.media.analysis import analyze_image_file
from backend.dataset.media.buckets import assign_bucket
from backend.dataset.media.thumbnails import generate_thumbnail, get_thumb_path
from backend.dataset.schemas import CropBox, DatasetItem, ImageTransformRequest
from backend.dataset.service.datasets import get_dataset
from backend.dataset.service.items import get_item
from backend.db import get_conn
from backend.path_safety import safe_subpath
from backend.utils import utc_now_iso

_ORIENTATION_OPERATIONS = frozenset({"rotate_cw", "rotate_ccw", "flip_horizontal", "flip_vertical"})


def _apply_orientation_op(img: Image.Image, operation: str) -> Image.Image:
    if operation == "rotate_cw":
        return img.transpose(Image.Transpose.ROTATE_270)
    if operation == "rotate_ccw":
        return img.transpose(Image.Transpose.ROTATE_90)
    if operation == "flip_horizontal":
        return img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if operation == "flip_vertical":
        return img.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    raise ValueError(f"Unsupported orientation operation: {operation}")


def prepare_managed_edit_target(dataset_id: str, item: DatasetItem) -> tuple[Path, Path]:
    """Ensure modifying an item never destroys the user's original image.

    Returns (target_write_path, original_backup_path).
    - If the source lives outside LoRA Studio's project uploads dir, keep it untouched as
      original_path and redirect writes to a managed edited copy inside
      projects/{dataset_id}/uploads/edited/.
    - If the source already lives inside project uploads dir and no backup exists yet, snapshot it
      once into projects/{dataset_id}/uploads/originals/.
    """
    source = Path(item.source_path).resolve()
    ds_uploads_root = get_project_uploads_dir(dataset_id).resolve()
    is_managed = source.is_relative_to(ds_uploads_root)

    if item.original_path and Path(item.original_path).is_file():
        return source, Path(item.original_path).resolve()

    if not is_managed:
        edited_dir = safe_subpath(ds_uploads_root, "edited")
        edited_dir.mkdir(parents=True, exist_ok=True)
        suffix = source.suffix or ".png"
        target = safe_subpath(edited_dir, f"{item.id}{suffix}")
        return target, source

    originals_dir = safe_subpath(ds_uploads_root, "originals")
    originals_dir.mkdir(parents=True, exist_ok=True)
    suffix = source.suffix or ".png"
    backup = safe_subpath(originals_dir, f"{item.id}{suffix}")
    if not backup.exists():
        shutil.copy2(source, backup)
    return source, backup


def commit_modified_item_image(
    dataset_id: str,
    item_id: str,
    new_source_path: Path,
    original_backup_path: Path | None,
    *,
    clear_crop: bool = True,
    active_variant_id: str | None = None,
) -> DatasetItem | None:
    """Re-analyze and persist updated image file metadata + regenerate thumbnail."""
    ds = get_dataset(dataset_id)
    if ds is None:
        return None
    new_w, new_h, sha256, dhash, blur_score = analyze_image_file(new_source_path)
    thumb_path = get_thumb_path(dataset_id, item_id)
    generate_thumbnail(new_source_path, thumb_path)

    file_size = new_source_path.stat().st_size if new_source_path.exists() else 0
    aspect_ratio = new_w / max(new_h, 1)
    effective_crop: CropBox | None = None
    if not clear_crop:
        existing_item = get_item(dataset_id, item_id)
        if existing_item is not None:
            effective_crop = existing_item.crop
    bucket, _ = assign_bucket(new_w, new_h, ds.target_resolution, effective_crop)
    now = utc_now_iso()

    with get_conn() as conn:
        if clear_crop:
            conn.execute(
                """
                UPDATE dataset_items
                SET source_path = ?, original_path = ?, active_variant_id = ?,
                    width = ?, height = ?, aspect_ratio = ?,
                    bucket_label = ?, crop_json = NULL, file_size = ?,
                    sha256 = ?, dhash = ?, blur_score = ?
                WHERE dataset_id = ? AND id = ?
                """,
                (
                    str(new_source_path.resolve()),
                    str(original_backup_path.resolve()) if original_backup_path else None,
                    active_variant_id,
                    new_w,
                    new_h,
                    aspect_ratio,
                    bucket.label,
                    file_size,
                    sha256,
                    dhash,
                    blur_score,
                    dataset_id,
                    item_id,
                ),
            )
        else:
            conn.execute(
                """
                UPDATE dataset_items
                SET source_path = ?, original_path = ?, active_variant_id = ?,
                    width = ?, height = ?, aspect_ratio = ?,
                    bucket_label = ?, file_size = ?, sha256 = ?, dhash = ?, blur_score = ?
                WHERE dataset_id = ? AND id = ?
                """,
                (
                    str(new_source_path.resolve()),
                    str(original_backup_path.resolve()) if original_backup_path else None,
                    active_variant_id,
                    new_w,
                    new_h,
                    aspect_ratio,
                    bucket.label,
                    file_size,
                    sha256,
                    dhash,
                    blur_score,
                    dataset_id,
                    item_id,
                ),
            )
        conn.execute("UPDATE datasets SET updated_at = ? WHERE id = ?", (now, dataset_id))

    return get_item(dataset_id, item_id)


def _stage_transformed_image(img: Image.Image, target_path: Path) -> Path:
    suffix = target_path.suffix.lower()
    temp_path = target_path.with_name(
        f".{target_path.stem}.{uuid.uuid4().hex[:8]}.tmp{target_path.suffix}"
    )
    try:
        if suffix in {".jpg", ".jpeg"}:
            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            img.save(temp_path, format="JPEG", quality=95)
        elif suffix == ".webp":
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
            img.save(temp_path, format="WEBP", quality=95)
        elif suffix == ".png":
            if img.mode not in ("RGB", "RGBA", "L"):
                img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
            img.save(temp_path, format="PNG")
        elif suffix == ".bmp":
            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            img.save(temp_path, format="BMP")
        elif suffix in {".tif", ".tiff"}:
            img.save(temp_path, format="TIFF")
        else:
            img.save(temp_path)
        return temp_path
    except Exception:
        temp_path.unlink(missing_ok=True)
        raise


def _save_transformed_image(img: Image.Image, target_path: Path) -> None:
    temp_path = _stage_transformed_image(img, target_path)
    try:
        temp_path.replace(target_path)
    except Exception:
        temp_path.unlink(missing_ok=True)
        raise


def _load_existing_item_variants(dataset_id: str, item_id: str) -> list[tuple[str, Path]]:
    variants_root = get_item_variants_dir(dataset_id, item_id, create=False).resolve()
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, file_path FROM dataset_item_variants WHERE dataset_id = ? AND item_id = ?",
            (dataset_id, item_id),
        ).fetchall()
    result: list[tuple[str, Path]] = []
    for row in rows:
        raw_path = row["file_path"]
        if not raw_path:
            continue
        candidate = Path(str(raw_path))
        if not candidate.is_file():
            continue
        resolved = candidate.resolve()
        if resolved.is_relative_to(variants_root):
            result.append((str(row["id"]), resolved))
    return result


def _copy_backup_atomic(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp_backup = dest.with_name(f".{dest.stem}.{uuid.uuid4().hex[:8]}.tmp{dest.suffix}")
    try:
        shutil.copy2(src, tmp_backup)
        tmp_backup.replace(dest)
    except Exception:
        tmp_backup.unlink(missing_ok=True)
        raise


def _transform_item_with_variants(
    existing: DatasetItem,
    operation: str,
    variants: list[tuple[str, Path]],
) -> DatasetItem | None:
    from backend.dataset.service.variants import _find_base_snapshot

    variants_dir = get_item_variants_dir(existing.dataset_id, existing.id, create=False).resolve()
    base_snap = _find_base_snapshot(existing.dataset_id, existing.id)
    source = Path(existing.source_path).resolve()

    # Plan: (input_path, output_path, variant_id_or_none)
    plan: list[tuple[Path, Path, str | None]] = []
    backup_copy_needed: tuple[Path, Path] | None = None

    if existing.active_variant_id is not None:
        if not any(v_id == existing.active_variant_id for v_id, _ in variants):
            return None
        existing_orig = Path(existing.original_path).resolve() if existing.original_path else None
        has_valid_orig = (
            existing_orig is not None
            and existing_orig.is_file()
            and not existing_orig.is_relative_to(variants_dir)
        )
        if base_snap is None and not has_valid_orig:
            return None

        if base_snap is not None:
            plan.append((base_snap, base_snap, None))
            if has_valid_orig:
                backup_path = existing_orig
            else:
                ds_uploads_root = get_project_uploads_dir(existing.dataset_id).resolve()
                originals_dir = safe_subpath(ds_uploads_root, "originals")
                suffix = base_snap.suffix or ".png"
                backup_path = safe_subpath(originals_dir, f"{existing.id}{suffix}")
                backup_copy_needed = (base_snap, backup_path)
        else:
            assert existing_orig is not None
            suffix = existing_orig.suffix or ".png"
            new_base_snap = safe_subpath(variants_dir, f"_base{suffix}")
            plan.append((existing_orig, new_base_snap, None))
            backup_path = existing_orig

        target_source_path = source
        next_active_variant_id: str | None = existing.active_variant_id
    else:
        target_source_path, backup_path = prepare_managed_edit_target(existing.dataset_id, existing)
        plan.append((source, target_source_path, None))
        if base_snap is not None and base_snap != source:
            plan.append((base_snap, base_snap, None))
        next_active_variant_id = None

    for v_id, v_path in variants:
        plan.append((v_path, v_path, v_id))

    staged: list[tuple[Path, Path, str | None, int, int]] = []
    try:
        for in_path, out_path, v_id in plan:
            with Image.open(in_path) as raw:
                img = _apply_orientation_op(ImageOps.exif_transpose(raw), operation)
                w, h = int(img.width), int(img.height)
                tmp_path = _stage_transformed_image(img, out_path)
            staged.append((tmp_path, out_path, v_id, w, h))

        if backup_copy_needed is not None:
            _copy_backup_atomic(backup_copy_needed[0], backup_copy_needed[1])

        variant_updates: list[tuple[int, int, int, str]] = []
        for tmp_path, out_path, v_id, w, h in staged:
            tmp_path.replace(out_path)
            if v_id is not None:
                size = int(out_path.stat().st_size) if out_path.exists() else 0
                variant_updates.append((w, h, size, v_id))
    except Exception:
        for tmp_path, _out_path, _v_id, _w, _h in staged:
            tmp_path.unlink(missing_ok=True)
        raise

    if variant_updates:
        with get_conn(immediate=True) as conn:
            conn.executemany(
                "UPDATE dataset_item_variants SET width = ?, height = ?, file_size = ? "
                "WHERE dataset_id = ? AND item_id = ? AND id = ?",
                [
                    (w, h, size, existing.dataset_id, existing.id, v_id)
                    for w, h, size, v_id in variant_updates
                ],
            )

    return commit_modified_item_image(
        existing.dataset_id,
        existing.id,
        target_source_path,
        backup_path,
        clear_crop=True,
        active_variant_id=next_active_variant_id,
    )


def transform_item_image(
    dataset_id: str,
    item_id: str,
    payload: ImageTransformRequest,
) -> DatasetItem | None:
    ds = get_dataset(dataset_id)
    if ds is None:
        return None
    existing = get_item(dataset_id, item_id)
    if existing is None:
        return None
    if existing.media_type == "video":
        raise ValueError("Image transforms are not supported on video clips.")

    if payload.operation == "revert_original":
        from backend.dataset.service.variants import (
            _find_base_snapshot,
            activate_item_original,
            delete_item_variants,
        )

        if (
            existing.active_variant_id is not None
            and _find_base_snapshot(existing.dataset_id, existing.id) is None
        ):
            return activate_item_original(existing.dataset_id, existing.id)
        if not existing.original_path or not Path(existing.original_path).is_file():
            raise ValueError("No original image backup available to revert")
        orig = Path(existing.original_path).resolve()
        cur = Path(existing.source_path).resolve()
        ds_uploads_root = get_project_uploads_dir(existing.dataset_id, create=False).resolve()
        variants_dir = get_item_variants_dir(
            existing.dataset_id, existing.id, create=False
        ).resolve()
        cur_in_variants = cur.is_relative_to(variants_dir)
        cleanup_after_commit: Path | None = None
        if orig.is_relative_to(ds_uploads_root):
            if cur.is_relative_to(ds_uploads_root) and not cur_in_variants and cur != orig:
                restored_path = cur
                cleanup_after_commit = orig
            else:
                restored_path = safe_subpath(
                    ds_uploads_root, f"{existing.id}{orig.suffix or '.png'}"
                )
                cleanup_after_commit = orig if orig != restored_path else None
            if restored_path != orig:
                tmp_restore = restored_path.with_name(
                    f".{restored_path.stem}.{uuid.uuid4().hex[:8]}.tmp{restored_path.suffix}"
                )
                try:
                    shutil.copy2(orig, tmp_restore)
                    tmp_restore.replace(restored_path)
                except Exception:
                    tmp_restore.unlink(missing_ok=True)
                    raise
        else:
            # External original -> point source_path back; clean edited copy after DB commit
            restored_path = orig
            if cur.is_relative_to(ds_uploads_root) and not cur_in_variants and cur != orig:
                cleanup_after_commit = cur
        result = commit_modified_item_image(
            existing.dataset_id,
            existing.id,
            restored_path,
            None,
            clear_crop=True,
            active_variant_id=None,
        )
        if cleanup_after_commit is not None:
            cleanup_after_commit.unlink(missing_ok=True)
        deleted_count, _ = delete_item_variants(existing.dataset_id, existing.id)
        if deleted_count > 0:
            return get_item(existing.dataset_id, existing.id)
        return result

    source = Path(existing.source_path)
    if not source.is_file():
        raise FileNotFoundError(f"Source image missing: {source}")

    if payload.operation in _ORIENTATION_OPERATIONS:
        existing_variants = _load_existing_item_variants(existing.dataset_id, existing.id)
        if existing_variants:
            synced = _transform_item_with_variants(existing, payload.operation, existing_variants)
            if synced is not None:
                return synced

    if existing.active_variant_id is not None:
        ds_uploads_root = get_project_uploads_dir(existing.dataset_id).resolve()
        variants_dir = get_item_variants_dir(
            existing.dataset_id, existing.id, create=False
        ).resolve()
        edited_dir = safe_subpath(ds_uploads_root, "edited")
        edited_dir.mkdir(parents=True, exist_ok=True)
        suffix = source.suffix or ".png"
        target_path = safe_subpath(edited_dir, f"{existing.id}{suffix}")
        existing_orig = Path(existing.original_path).resolve() if existing.original_path else None
        if (
            existing_orig is not None
            and existing_orig.is_file()
            and not existing_orig.is_relative_to(variants_dir)
        ):
            backup_path = existing_orig
        else:
            originals_dir = safe_subpath(ds_uploads_root, "originals")
            originals_dir.mkdir(parents=True, exist_ok=True)
            backup_path = safe_subpath(originals_dir, f"{existing.id}{suffix}")
            tmp_backup = backup_path.with_name(
                f".{backup_path.stem}.{uuid.uuid4().hex[:8]}.tmp{suffix}"
            )
            try:
                shutil.copy2(source, tmp_backup)
                tmp_backup.replace(backup_path)
            except Exception:
                tmp_backup.unlink(missing_ok=True)
                raise
    else:
        target_path, backup_path = prepare_managed_edit_target(existing.dataset_id, existing)

    with Image.open(source) as raw:
        img = ImageOps.exif_transpose(raw)
        if payload.operation in _ORIENTATION_OPERATIONS:
            img = _apply_orientation_op(img, payload.operation)
        elif payload.operation == "apply_crop":
            crop = payload.crop or existing.crop
            if crop is None:
                raise ValueError("No crop frame specified")
            orig_w, orig_h = img.size
            left = max(0, min(orig_w - 1, round(crop.x * orig_w)))
            top = max(0, min(orig_h - 1, round(crop.y * orig_h)))
            right = max(left + 1, min(orig_w, round((crop.x + crop.width) * orig_w)))
            bottom = max(top + 1, min(orig_h, round((crop.y + crop.height) * orig_h)))
            img = img.crop((left, top, right, bottom))

        _save_transformed_image(img, target_path)

    result = commit_modified_item_image(
        existing.dataset_id,
        existing.id,
        target_path,
        backup_path,
        clear_crop=True,
        active_variant_id=None,
    )
    from backend.dataset.service.variants import delete_item_variants

    deleted_count, _ = delete_item_variants(existing.dataset_id, existing.id)
    if deleted_count > 0:
        return get_item(existing.dataset_id, existing.id)
    return result
