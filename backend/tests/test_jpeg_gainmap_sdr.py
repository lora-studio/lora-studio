from __future__ import annotations

import io
import struct
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image, ImageChops

from backend.dataset.media.jpeg_sdr import load_sdr_jpeg_bytes, strip_jpeg_gainmap_bytes


def _make_jpeg_bytes(
    size: tuple[int, int] = (96, 64),
    color: tuple[int, int, int] = (80, 140, 210),
    *,
    progressive: bool = False,
    exif_orientation: int | None = None,
) -> bytes:
    img = Image.new("RGB", size, color)
    for x in range(size[0]):
        img.putpixel((x, x % size[1]), ((x * 7) % 256, 40, 200))
    buf = io.BytesIO()
    save_kwargs: dict[str, object] = {"format": "JPEG", "quality": 92, "progressive": progressive}
    if exif_orientation is not None:
        exif = img.getexif()
        exif[274] = exif_orientation
        save_kwargs["exif"] = exif.tobytes()
    img.save(buf, **save_kwargs)
    return buf.getvalue()


def _make_segment(marker: int, payload: bytes) -> bytes:
    return bytes((0xFF, marker)) + struct.pack(">H", len(payload) + 2) + payload


def _inject_segments_after_soi(jpeg_bytes: bytes, segments: list[bytes]) -> bytes:
    assert jpeg_bytes[:2] == b"\xff\xd8"
    return b"\xff\xd8" + b"".join(segments) + jpeg_bytes[2:]


def _make_apple_hdr_gainmap_jpeg(*, progressive: bool = False) -> tuple[bytes, bytes]:
    """Synthesize an iPhone-style SDR JPEG with APP2 MPF + APP10 AROT + trailing HDR gain map."""
    primary = _make_jpeg_bytes((120, 80), progressive=progressive, exif_orientation=6)
    mpf_seg = _make_segment(0xE2, b"MPF\x00MM\x00*\x00\x00\x00\x08dummy-mpf-directory")
    arot_seg = _make_segment(0xEA, b"AROT\x00\x00\x00\x00dummy-offset-table")
    primary_with_hdr_headers = _inject_segments_after_soi(primary, [mpf_seg, arot_seg])

    gainmap = _make_jpeg_bytes((60, 40), color=(128, 128, 128))
    apple_xmp = _make_segment(
        0xE1,
        b"http://ns.adobe.com/xap/1.0/\x00"
        b'<x:xmpmeta xmlns:apdi="http://ns.apple.com/pixeldatainfo/1.0/" '
        b'xmlns:HDRGainMap="http://ns.apple.com/HDRGainMap/1.0/">'
        b"<apdi:AuxiliaryImageType>urn:com:apple:photo:2020:aux:hdrgainmap</apdi:AuxiliaryImageType>"
        b"</x:xmpmeta>",
    )
    trailing_gainmap = _inject_segments_after_soi(gainmap, [apple_xmp])
    return primary, primary_with_hdr_headers + trailing_gainmap


def _make_android_ultrahdr_jpeg() -> tuple[bytes, bytes]:
    """Synthesize an Android Ultra HDR / ISO 21496-1 JPEG with XMP hdrgm + ISO APP2 + gain map."""
    primary = _make_jpeg_bytes((100, 72), color=(210, 120, 90), exif_orientation=1)
    xmp_seg = _make_segment(
        0xE1,
        b"http://ns.adobe.com/xap/1.0/\x00"
        b'<x:xmpmeta xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/">'
        b'<rdf:Description hdrgm:Version="1.0" Item:Semantic="GainMap"/>'
        b"</x:xmpmeta>",
    )
    iso_seg = _make_segment(0xE2, b"urn:iso:std:iso:ts:21496\x00\x00\x00\x00")
    mpf_seg = _make_segment(0xE2, b"MPF\x00MM\x00*\x00\x00\x00\x08")
    primary_with_hdr = _inject_segments_after_soi(primary, [xmp_seg, iso_seg, mpf_seg])
    trailing = _make_jpeg_bytes((50, 36), color=(90, 90, 90))
    return primary, primary_with_hdr + trailing


def _assert_bit_identical_pixels(raw_a: bytes, raw_b: bytes) -> None:
    with Image.open(io.BytesIO(raw_a)) as im_a, Image.open(io.BytesIO(raw_b)) as im_b:
        assert im_a.size == im_b.size
        assert ImageChops.difference(im_a.convert("RGB"), im_b.convert("RGB")).getbbox() is None


def test_strip_apple_hdr_gainmap_losslessly_preserves_pixels_and_exif() -> None:
    primary, hdr_jpeg = _make_apple_hdr_gainmap_jpeg()

    stripped = strip_jpeg_gainmap_bytes(hdr_jpeg)
    assert stripped is not None
    assert b"MPF\x00" not in stripped
    assert b"AROT" not in stripped
    assert b"hdrgainmap" not in stripped
    assert stripped.endswith(b"\xff\xd9")
    assert len(stripped) < len(hdr_jpeg)

    _assert_bit_identical_pixels(primary, stripped)
    with Image.open(io.BytesIO(stripped)) as im:
        assert im.getexif().get(274) == 6


def test_strip_progressive_and_android_ultrahdr_gainmaps() -> None:
    prog_primary, prog_hdr = _make_apple_hdr_gainmap_jpeg(progressive=True)
    prog_stripped = strip_jpeg_gainmap_bytes(prog_hdr)
    assert prog_stripped is not None
    assert b"hdrgainmap" not in prog_stripped
    _assert_bit_identical_pixels(prog_primary, prog_stripped)

    ultra_primary, ultra_hdr = _make_android_ultrahdr_jpeg()
    ultra_stripped = strip_jpeg_gainmap_bytes(ultra_hdr)
    assert ultra_stripped is not None
    assert b"hdrgm" not in ultra_stripped
    assert b"urn:iso:std:iso:ts:21496" not in ultra_stripped
    assert b"MPF\x00" not in ultra_stripped
    _assert_bit_identical_pixels(ultra_primary, ultra_stripped)


def test_standard_sdr_and_non_hdr_mpf_and_png_pass_through(tmp_path: Path) -> None:
    # Standard SDR JPEG with ICC profile
    sdr = _make_jpeg_bytes((64, 64))
    icc_seg = _make_segment(0xE2, b"ICC_PROFILE\x00\x01\x01dummy-icc")
    sdr_with_icc = _inject_segments_after_soi(sdr, [icc_seg])
    sdr_path = tmp_path / "normal.jpg"
    sdr_path.write_bytes(sdr_with_icc)
    assert load_sdr_jpeg_bytes(sdr_path) is None

    # Non-HDR MPF (e.g. camera preview thumbnail with no gainmap signatures)
    mpf_seg = _make_segment(0xE2, b"MPF\x00MM\x00*\x00\x00\x00\x08")
    non_hdr_mpf = _inject_segments_after_soi(sdr, [mpf_seg]) + _make_jpeg_bytes((32, 32))
    mpf_path = tmp_path / "camera_mpf.jpg"
    mpf_path.write_bytes(non_hdr_mpf)
    assert load_sdr_jpeg_bytes(mpf_path) is None

    # PNG passthrough
    png_path = tmp_path / "sample.png"
    Image.new("RGB", (32, 32), (10, 20, 30)).save(png_path, format="PNG")
    assert load_sdr_jpeg_bytes(png_path) is None

    # Malformed JPEG safely returns None
    bad_path = tmp_path / "corrupt.jpg"
    bad_path.write_bytes(b"\xff\xd8\xff\xe2\x00\x08MPF\x00\x00\x00truncated")
    assert load_sdr_jpeg_bytes(bad_path) is None


def test_item_image_and_original_endpoints_serve_sdr_jpeg_without_mutating_disk(
    api_client: TestClient,
    tmp_path: Path,
) -> None:
    primary, hdr_jpeg = _make_apple_hdr_gainmap_jpeg()
    src_dir = tmp_path / "icloud_photos"
    src_dir.mkdir()
    photo_path = src_dir / "IMG_7933.JPG"
    photo_path.write_bytes(hdr_jpeg)

    ds_resp = api_client.post("/api/datasets", json={"name": "HDR Zoom Test", "trigger_word": ""})
    assert ds_resp.status_code == 201
    dataset_id = ds_resp.json()["id"]

    imp_resp = api_client.post(
        f"/api/datasets/{dataset_id}/import-folder",
        json={"folder_path": str(src_dir), "recursive": False},
    )
    assert imp_resp.status_code == 200
    item_id = imp_resp.json()["items"][0]["id"]

    # /image must serve the lossless SDR JPEG without gainmap data
    img_resp = api_client.get(f"/api/datasets/{dataset_id}/items/{item_id}/image")
    assert img_resp.status_code == 200
    assert img_resp.headers["content-type"].startswith("image/jpeg")
    assert b"MPF\x00" not in img_resp.content
    assert b"hdrgainmap" not in img_resp.content
    assert img_resp.content.endswith(b"\xff\xd9")
    _assert_bit_identical_pixels(primary, img_resp.content)

    # Original file on disk must remain completely untouched
    assert photo_path.read_bytes() == hdr_jpeg

    # Create an edit so /original becomes active (pointing to untouched HDR original)
    tr_resp = api_client.post(
        f"/api/datasets/{dataset_id}/items/{item_id}/transform",
        json={"operation": "flip_horizontal"},
    )
    assert tr_resp.status_code == 200
    assert tr_resp.json()["has_original_backup"] is True

    orig_resp = api_client.get(f"/api/datasets/{dataset_id}/items/{item_id}/original")
    assert orig_resp.status_code == 200
    assert orig_resp.headers["content-type"].startswith("image/jpeg")
    assert b"MPF\x00" not in orig_resp.content
    assert b"hdrgainmap" not in orig_resp.content
    _assert_bit_identical_pixels(primary, orig_resp.content)
