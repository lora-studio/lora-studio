from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from backend.config import get_project_uploads_dir
from backend.dataset import collection_importer, service
from backend.dataset.media.image_formats import ensure_image_codecs_registered
from backend.dataset.schemas import DatasetCreate


def _save_heic(
    path: Path,
    size: tuple[int, int] = (48, 32),
    *,
    mode: str = "RGB",
    color: tuple[int, ...] = (120, 80, 200),
    exif_orientation: int | None = None,
) -> None:
    ensure_image_codecs_registered()
    img = Image.new(mode, size, color)
    save_kwargs: dict[str, object] = {}
    if exif_orientation is not None:
        exif = Image.Exif()
        exif[274] = exif_orientation
        save_kwargs["exif"] = exif.tobytes()
    img.save(path, format="HEIF", **save_kwargs)


def test_import_icloud_folder_converts_heic_keeps_jpg_and_skips_mov(
    tmp_path: Path,
    api_client: TestClient,
) -> None:
    ds = service.create_dataset(DatasetCreate(name="iCloud Batch", trigger_word="alice"))

    icloud_dir = tmp_path / "iCloud Photos"
    icloud_dir.mkdir()
    jpg_path = icloud_dir / "IMG_0001.JPG"
    heic_path = icloud_dir / "IMG_0002.HEIC"
    heic_caption = icloud_dir / "IMG_0002.txt"
    mov_path = icloud_dir / "IMG_0003.MOV"

    Image.new("RGB", (64, 48), (10, 120, 60)).save(jpg_path, format="JPEG", quality=92)
    _save_heic(heic_path, (80, 60), color=(200, 140, 40))
    heic_caption.write_text("alice, sunny beach portrait", encoding="utf-8")
    mov_path.write_bytes(b"\x00\x00\x00\x18ftypqt  ")

    result = service.import_paths(ds.id, [str(icloud_dir)], recursive=True)

    assert result.imported_count == 2
    assert len(result.errors) == 1
    assert "IMG_0003.MOV" in result.errors[0]
    assert heic_path.is_file()

    by_name = {item.filename: item for item in result.items}
    assert "IMG_0001.JPG" in by_name
    assert "IMG_0002.jpg" in by_name

    jpg_item = by_name["IMG_0001.JPG"]
    heic_item = by_name["IMG_0002.jpg"]

    assert Path(jpg_item.source_path).resolve() == jpg_path.resolve()
    assert Path(heic_item.source_path).suffix == ".jpg"
    assert Path(heic_item.source_path).parent == (get_project_uploads_dir(ds.id) / "converted")
    assert heic_item.original_path is None
    assert heic_item.width == 80
    assert heic_item.height == 60
    assert heic_item.caption == "sunny beach portrait"

    # Both full image and thumbnail endpoints serve valid image bytes for converted HEIC
    img_resp = api_client.get(heic_item.image_url)
    assert img_resp.status_code == 200
    assert img_resp.content[:2] == b"\xff\xd8"

    thumb_resp = api_client.get(heic_item.thumb_url)
    assert thumb_resp.status_code == 200
    assert len(thumb_resp.content) > 0

    # Re-importing the same folder deduplicates both native JPG and converted HEIC
    second = service.import_paths(ds.id, [str(icloud_dir)], recursive=True)
    assert second.imported_count == 0
    assert second.skipped_count == 2
    assert len(service.list_items(ds.id)) == 2

    # Deleting the converted item removes its managed converted file; re-import restores it
    converted_file = Path(heic_item.source_path)
    assert converted_file.is_file()
    assert service.delete_items(ds.id, [heic_item.id]) == 1
    assert not converted_file.exists()
    assert heic_path.is_file()

    third = service.import_paths(ds.id, [str(icloud_dir)], recursive=True)
    assert third.imported_count == 1
    assert third.items[0].filename == "IMG_0002.jpg"


def test_import_converts_alpha_heic_avif_tiff_bmp_and_exif_orientation(tmp_path: Path) -> None:
    ds = service.create_dataset(DatasetCreate(name="Multi Formats"))
    src_dir = tmp_path / "formats"
    src_dir.mkdir()

    # Alpha HEIC -> lossless PNG preserving RGBA
    alpha_heic = src_dir / "sticker.heic"
    _save_heic(alpha_heic, (40, 40), mode="RGBA", color=(255, 0, 128, 128))

    # Rotated HEIC (EXIF orientation 6 = 90deg CW) -> baked into upright 32x64 JPEG
    rotated_heic = src_dir / "rotated.heif"
    _save_heic(rotated_heic, (64, 32), color=(40, 90, 180), exif_orientation=6)

    # AVIF -> JPEG
    avif_path = src_dir / "modern.avif"
    Image.new("RGB", (50, 30), (20, 180, 120)).save(avif_path, format="AVIF")

    # JFIF -> JPEG
    jfif_path = src_dir / "legacy.jfif"
    Image.new("RGB", (44, 22), (80, 80, 80)).save(jfif_path, format="JPEG")

    # TIFF & BMP -> lossless PNG (including 16-bit grayscale and CMYK)
    tiff_path = src_dir / "scan.tiff"
    Image.new("RGB", (36, 24), (10, 20, 30)).save(tiff_path, format="TIFF")
    tiff16_path = src_dir / "depth16.tif"
    Image.new("I;16", (24, 24), 32768).save(tiff16_path, format="TIFF")
    cmyk_path = src_dir / "print.tif"
    Image.new("CMYK", (24, 24), (0, 255, 255, 0)).save(cmyk_path, format="TIFF")
    bmp_path = src_dir / "raw.bmp"
    Image.new("RGB", (28, 20), (30, 40, 50)).save(bmp_path, format="BMP")

    result = service.import_folder(ds.id, str(src_dir), recursive=False)
    assert result.errors == []
    assert result.imported_count == 8

    by_name = {it.filename: it for it in result.items}
    assert set(by_name.keys()) == {
        "sticker.png",
        "rotated.jpg",
        "modern.jpg",
        "legacy.jpg",
        "scan.png",
        "depth16.png",
        "print.png",
        "raw.png",
    }

    with Image.open(by_name["depth16.png"].source_path) as depth_img:
        assert depth_img.mode == "RGB"
        assert depth_img.getpixel((0, 0)) == (128, 128, 128)

    with Image.open(by_name["print.png"].source_path) as cmyk_img:
        assert cmyk_img.mode == "RGB"

    with Image.open(by_name["sticker.png"].source_path) as sticker_img:
        assert sticker_img.format == "PNG"
        assert sticker_img.mode == "RGBA"
        assert sticker_img.getpixel((0, 0))[3] == 128

    assert by_name["rotated.jpg"].width == 32
    assert by_name["rotated.jpg"].height == 64


def test_upload_and_zip_archive_convert_heic_and_clean_staged_source(
    tmp_path: Path,
    api_client: TestClient,
) -> None:
    ds = service.create_dataset(DatasetCreate(name="Upload HEIC"))

    heic_buf = io.BytesIO()
    ensure_image_codecs_registered()
    Image.new("RGB", (42, 28), (150, 50, 90)).save(heic_buf, format="HEIF")
    heic_bytes = heic_buf.getvalue()

    resp = api_client.post(
        f"/api/datasets/{ds.id}/upload",
        files=[
            ("files", ("portrait.heic", heic_bytes, "image/heic")),
            ("files", ("portrait.txt", b"studio headshot", "text/plain")),
        ],
    )
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["imported_count"] == 1
    assert payload["items"][0]["filename"] == "portrait.jpg"
    assert payload["items"][0]["caption"] == "studio headshot"

    # Staged raw .heic must be removed after conversion so we do not keep duplicate copies
    uploads_root = get_project_uploads_dir(ds.id)
    assert list(uploads_root.rglob("*.heic")) == []

    # ZIP archive containing HEIC + sidecar .txt
    zip_path = tmp_path / "icloud_pack.zip"
    with zipfile.ZipFile(zip_path, "w") as zf:
        zf.writestr("nested/photo_one.HEIC", heic_bytes)
        zf.writestr("nested/photo_one.txt", "golden hour portrait")

    arch_res = service.import_paths(ds.id, [str(zip_path)], recursive=True)
    assert arch_res.imported_count == 1
    assert arch_res.errors == []
    assert arch_res.items[0].filename == "photo_one.jpg"
    assert arch_res.items[0].caption == "golden hour portrait"
    assert list(uploads_root.rglob("*.HEIC")) == []


def test_collection_import_handles_heic_with_hf_metadata_jsonl(tmp_path: Path) -> None:
    folder = tmp_path / "heic_collection"
    folder.mkdir()
    _save_heic(folder / "shot_01.heic", (64, 64), color=(90, 110, 130))
    (folder / "metadata.jsonl").write_text(
        json.dumps({"file_name": "shot_01.heic", "text": "minimalist studio portrait"}) + "\n",
        encoding="utf-8",
    )

    col_res = collection_importer.import_collection_from_paths([str(folder)])
    assert col_res.import_result.imported_count == 1
    item = col_res.import_result.items[0]
    assert item.filename == "shot_01.jpg"
    assert item.caption == "minimalist studio portrait"
    assert Path(item.source_path).suffix == ".jpg"


def test_corrupt_heic_fails_gracefully_and_video_project_rejects_heic(tmp_path: Path) -> None:
    img_ds = service.create_dataset(DatasetCreate(name="Corrupt Test"))
    bad_heic = tmp_path / "broken.heic"
    bad_heic.write_bytes(b"not a valid heif stream")

    res = service.import_paths(img_ds.id, [str(bad_heic)], recursive=False)
    assert res.imported_count == 0
    assert len(res.errors) == 1
    assert "broken.heic" in res.errors[0]
    converted_dir = get_project_uploads_dir(img_ds.id) / "converted"
    assert not list(converted_dir.glob("*")) if converted_dir.exists() else True

    vid_ds = service.create_dataset(DatasetCreate(name="Video Proj", modality="video"))
    valid_heic = tmp_path / "still.heic"
    _save_heic(valid_heic, (32, 32))
    vid_res = service.import_paths(vid_ds.id, [str(valid_heic)], recursive=False)
    assert vid_res.imported_count == 0
    assert len(vid_res.errors) == 1
    assert "Video LoRA project" in vid_res.errors[0]
