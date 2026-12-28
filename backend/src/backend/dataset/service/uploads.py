from __future__ import annotations

import asyncio
import contextlib
import shutil
import uuid
from io import BufferedWriter
from pathlib import Path

from fastapi import UploadFile

from backend.config import get_uploads_dir
from backend.dataset.archives import (
    ARCHIVE_SUFFIXES,
    extract_archive,
    is_ignored_metadata_path,
    is_supported_archive,
    is_unsupported_archive,
    sanitize_relative_path,
)
from backend.dataset.schemas import CollectionImportResult, DatasetItem, ImportResult
from backend.dataset.service.common import DatasetNotFoundError
from backend.dataset.service.datasets import get_dataset
from backend.dataset.service.ingest import _ingest_entry_for_modality
from backend.db import get_conn
from backend.path_safety import safe_relpath, safe_subpath

_UPLOAD_CHUNK_BYTES = 1024 * 1024  # 1 MiB
_MAX_UPLOAD_TOTAL_BYTES = 4 * 1024 * 1024 * 1024  # 4 GiB per upload request


def _strip_archive_ext(name: str) -> str:
    low = name.lower()
    for suffix in ARCHIVE_SUFFIXES:
        if low.endswith(suffix):
            return name[: -len(suffix)]
    return Path(name).stem


def import_staged_dir(
    dataset_id: str,
    batch_dir: Path,
    staged_archives: list[Path],
    *,
    initial_errors: list[str] | None = None,
    initial_skipped: int = 0,
) -> ImportResult:
    ds = get_dataset(dataset_id)
    if ds is None:
        shutil.rmtree(batch_dir, ignore_errors=True)
        raise DatasetNotFoundError("Dataset not found")

    with get_conn() as conn:
        rows = conn.execute(
            "SELECT source_path FROM dataset_items WHERE dataset_id = ?",
            (dataset_id,),
        ).fetchall()
    existing_paths = {row["source_path"] for row in rows}

    imported: list[DatasetItem] = []
    skipped = initial_skipped
    errors: list[str] = list(initial_errors or [])

    for archive_path in staged_archives:
        extract_target = batch_dir / f"_extracted_{uuid.uuid4().hex[:6]}"
        try:
            extract_archive(archive_path, extract_target)
        except Exception as exc:
            shutil.rmtree(extract_target, ignore_errors=True)
            errors.append(f"{archive_path.name}: {exc}")
        finally:
            archive_path.unlink(missing_ok=True)

    for entry in sorted(batch_dir.rglob("*")):
        if not entry.is_file():
            continue
        if is_ignored_metadata_path(entry.relative_to(batch_dir).parts):
            entry.unlink(missing_ok=True)
            continue
        item, err, handled = _ingest_entry_for_modality(
            dataset_id,
            ds.target_resolution,
            ds.modality,
            entry,
            existing_paths,
            remove_mismatched=True,
        )
        if handled:
            if err:
                entry.unlink(missing_ok=True)
                errors.append(err)
            elif item is None:
                skipped += 1
            else:
                imported.append(item)
        elif entry.suffix.lower() in {".txt", ".json", ".jsonl"}:
            continue
        else:
            entry.unlink(missing_ok=True)
            skipped += 1

    if not imported:
        shutil.rmtree(batch_dir, ignore_errors=True)

    return ImportResult(
        imported_count=len(imported),
        skipped_count=skipped,
        errors=errors,
        items=imported,
    )


def import_uploaded_files(
    dataset_id: str,
    files: list[tuple[str, bytes]],
) -> ImportResult:
    ds = get_dataset(dataset_id)
    if ds is None:
        raise DatasetNotFoundError("Dataset not found")

    batch_dir = safe_subpath(get_uploads_dir(), ds.id, f"batch_{uuid.uuid4().hex[:8]}")
    batch_dir.mkdir(parents=True, exist_ok=True)
    batch_root = batch_dir.resolve()

    skipped = 0
    errors: list[str] = []
    staged_archives: list[Path] = []

    for filename, content in files:
        rel = sanitize_relative_path(filename)
        if rel is None:
            continue
        try:
            dest = safe_relpath(batch_root, rel)
        except ValueError:
            skipped += 1
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(content)

        if is_supported_archive(dest):
            staged_archives.append(dest)
        elif is_unsupported_archive(dest):
            dest.unlink(missing_ok=True)
            errors.append(f"{dest.name}: .rar/.7z archives are not supported (use .zip or .tar.gz)")

    return import_staged_dir(
        dataset_id,
        batch_dir,
        staged_archives,
        initial_errors=errors,
        initial_skipped=skipped,
    )


def _ensure_dir_resolved(dest_dir: Path) -> Path:
    dest_dir.mkdir(parents=True, exist_ok=True)
    return dest_dir.resolve()


def _open_dest_wb(dest: Path) -> BufferedWriter:
    dest.parent.mkdir(parents=True, exist_ok=True)
    return dest.open("wb")


async def stream_uploads_to_dir(
    uploads: list[UploadFile],
    dest_dir: Path,
    *,
    default_filename: str,
    reject_unsupported_archive: bool = False,
) -> tuple[list[Path], list[str], int, str | None]:
    """Stream multipart uploads to disk in chunks without buffering entire payloads in RAM."""
    dest_root = await asyncio.to_thread(_ensure_dir_resolved, dest_dir)
    staged_archives: list[Path] = []
    errors: list[str] = []
    skipped = 0
    total_written = 0
    first_rel_name: str | None = None
    closed_ids: set[int] = set()

    async def _close_upload(item: UploadFile) -> None:
        item_id = id(item)
        if item_id not in closed_ids:
            closed_ids.add(item_id)
            await item.close()

    try:
        for upload in uploads:
            rel = sanitize_relative_path(upload.filename or default_filename)
            if rel is None:
                await _close_upload(upload)
                continue
            if first_rel_name is None:
                first_rel_name = (
                    rel.parts[0] if len(rel.parts) > 1 else _strip_archive_ext(rel.name)
                )
            try:
                dest = safe_relpath(dest_root, rel)
            except ValueError:
                skipped += 1
                await _close_upload(upload)
                continue

            fh: BufferedWriter | None = None
            try:
                fh = await asyncio.to_thread(_open_dest_wb, dest)
                while True:
                    chunk = await upload.read(_UPLOAD_CHUNK_BYTES)
                    if not chunk:
                        break
                    total_written += len(chunk)
                    if total_written > _MAX_UPLOAD_TOTAL_BYTES:
                        raise ValueError("Upload exceeds maximum allowed size (4 GiB).")
                    await asyncio.to_thread(fh.write, chunk)
            except Exception:
                if fh is not None:
                    await asyncio.to_thread(fh.close)
                    fh = None
                await asyncio.to_thread(dest.unlink, missing_ok=True)
                raise
            finally:
                if fh is not None:
                    await asyncio.to_thread(fh.close)
                await _close_upload(upload)

            if is_supported_archive(dest):
                staged_archives.append(dest)
            elif is_unsupported_archive(dest):
                await asyncio.to_thread(dest.unlink, missing_ok=True)
                msg = f"{dest.name}: .rar/.7z archives are not supported (use .zip or .tar.gz)"
                if reject_unsupported_archive:
                    raise ValueError(msg)
                errors.append(msg)
    finally:
        for remaining in uploads:
            with contextlib.suppress(Exception):
                await _close_upload(remaining)

    return staged_archives, errors, skipped, first_rel_name


async def stage_and_import_dataset_uploads(
    dataset_id: str,
    files: list[UploadFile],
) -> ImportResult:
    """Validate dataset, stream uploaded images/archives to disk, and ingest them."""
    ds = await asyncio.to_thread(get_dataset, dataset_id)
    if ds is None:
        raise DatasetNotFoundError("Dataset not found")
    batch_dir = safe_subpath(get_uploads_dir(), ds.id, f"batch_{uuid.uuid4().hex[:8]}")
    try:
        staged_archives, errors, skipped, _ = await stream_uploads_to_dir(
            files,
            batch_dir,
            default_filename="clip.mp4" if ds.modality == "video" else "image.png",
        )
        return await asyncio.to_thread(
            import_staged_dir,
            ds.id,
            batch_dir,
            staged_archives,
            initial_errors=errors,
            initial_skipped=skipped,
        )
    except Exception:
        await asyncio.to_thread(shutil.rmtree, batch_dir, True)
        raise


async def stage_and_import_collection_uploads(
    files: list[UploadFile],
    *,
    explicit_name: str | None = None,
) -> CollectionImportResult:
    """Stream collection uploads to staging storage and import as a new dataset."""
    from backend.dataset import collection_importer

    staging_dir = get_uploads_dir() / "_staging" / f"col_{uuid.uuid4().hex[:10]}"
    try:
        staged_archives, _errors, _skipped, fallback_name = await stream_uploads_to_dir(
            files,
            staging_dir,
            default_filename="collection.zip",
            reject_unsupported_archive=True,
        )
        return await asyncio.to_thread(
            collection_importer.import_collection_from_staged_dir,
            staging_dir,
            staged_archives,
            fallback_name=fallback_name or "Imported Dataset",
            explicit_name=explicit_name,
        )
    except Exception:
        await asyncio.to_thread(shutil.rmtree, staging_dir, True)
        raise
