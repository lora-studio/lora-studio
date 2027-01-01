from __future__ import annotations

import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend.app import create_app
from backend.dataset.media.exporter import export_dataset_to_zip
from backend.dataset.schemas import DatasetCreate, DatasetExportRequest
from backend.dataset.service.datasets import create_dataset
from backend.db import get_conn, init_db
from backend.utils import utc_now_iso


def _make_png(path: Path, color: tuple[int, int, int] = (120, 140, 180)) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", (64, 64), color)
    img.save(path, format="PNG")
    return path


def _create_dataset_with_images(
    client: TestClient, name: str, paths: list[Path]
) -> tuple[str, list[dict]]:
    ds_resp = client.post(
        "/api/datasets",
        json={"name": name, "trigger_word": "tok", "target_resolution": 1024},
    )
    assert ds_resp.status_code == 201
    dataset_id = ds_resp.json()["id"]
    imp_resp = client.post(
        f"/api/datasets/{dataset_id}/import-paths",
        json={"paths": [str(p) for p in paths], "recursive": False},
    )
    assert imp_resp.status_code == 200
    items = imp_resp.json()["items"]
    assert len(items) == len(paths)
    return dataset_id, items


def test_rename_photo_preserves_extension_and_leaves_disk_file_untouched(tmp_path: Path) -> None:
    app = create_app()
    with TestClient(app) as client:
        src = _make_png(tmp_path / "orig_a.png")
        dataset_id, [item] = _create_dataset_with_images(client, "Rename Demo", [src])

        # Stem-only rename appends original extension
        resp = client.patch(
            f"/api/datasets/{dataset_id}/items/{item['id']}",
            json={"filename": "studio_01"},
        )
        assert resp.status_code == 200
        updated = resp.json()
        assert updated["filename"] == "studio_01.png"
        assert updated["source_path"] == item["source_path"]
        assert src.is_file()

        # Matching extension rename works
        resp2 = client.patch(
            f"/api/datasets/{dataset_id}/items/{item['id']}",
            json={"filename": "studio_02.png"},
        )
        assert resp2.status_code == 200
        assert resp2.json()["filename"] == "studio_02.png"

        # Case-only rename on the same item succeeds
        resp3 = client.patch(
            f"/api/datasets/{dataset_id}/items/{item['id']}",
            json={"filename": "Studio_02.png"},
        )
        assert resp3.status_code == 200
        assert resp3.json()["filename"] == "Studio_02.png"

        # Internal dots in stem are allowed
        resp4 = client.patch(
            f"/api/datasets/{dataset_id}/items/{item['id']}",
            json={"filename": "alice.v2"},
        )
        assert resp4.status_code == 200
        assert resp4.json()["filename"] == "alice.v2.png"

        # Verify persisted in list and detail endpoints
        get_resp = client.get(f"/api/datasets/{dataset_id}/items/{item['id']}")
        assert get_resp.status_code == 200
        assert get_resp.json()["filename"] == "alice.v2.png"
        list_resp = client.get(f"/api/datasets/{dataset_id}/items")
        assert list_resp.status_code == 200
        assert list_resp.json()[0]["filename"] == "alice.v2.png"


def test_rename_duplicate_rules_scoped_per_dataset(tmp_path: Path) -> None:
    app = create_app()
    with TestClient(app) as client:
        p1 = _make_png(tmp_path / "one.png", (10, 20, 30))
        p2 = _make_png(tmp_path / "two.png", (40, 50, 60))
        p3 = _make_png(tmp_path / "three.png", (70, 80, 90))
        ds_a, [item_a1, item_a2] = _create_dataset_with_images(client, "DS A", [p1, p2])
        ds_b, [item_b1] = _create_dataset_with_images(client, "DS B", [p3])

        # Case-insensitive collision in same dataset fails
        dup = client.patch(
            f"/api/datasets/{ds_a}/items/{item_a2['id']}",
            json={"filename": "ONE.PNG"},
        )
        assert dup.status_code == 400
        assert "already exists" in dup.json()["detail"].lower()

        # Same filename in a different dataset succeeds
        ok_other = client.patch(
            f"/api/datasets/{ds_b}/items/{item_b1['id']}",
            json={"filename": item_a1["filename"]},
        )
        assert ok_other.status_code == 200
        assert ok_other.json()["filename"] == "one.png"


@pytest.mark.parametrize(
    "bad_name",
    [
        "",
        "   ",
        "../evil.png",
        "a/b.png",
        "a\\b.png",
        "C:foo.png",
        "foo:bar.png",
        "CON",
        "NUL.png",
        "COM1.png",
        "bad*name",
        "bad?name",
        "bad<name>",
        'bad"name',
        "bad|name",
        ".png",
        "..png",
        "foo.",
        "foo.jpg",
    ],
)
def test_rename_rejects_invalid_and_unsafe_filenames(tmp_path: Path, bad_name: str) -> None:
    app = create_app()
    with TestClient(app) as client:
        src = _make_png(tmp_path / "safe.png")
        dataset_id, [item] = _create_dataset_with_images(client, "Safety DS", [src])

        resp = client.patch(
            f"/api/datasets/{dataset_id}/items/{item['id']}",
            json={"filename": bad_name},
        )
        assert resp.status_code in (400, 422), (
            f"Expected rejection for {bad_name!r}, got {resp.status_code}"
        )

        # Original filename remains unchanged
        still = client.get(f"/api/datasets/{dataset_id}/items/{item['id']}")
        assert still.status_code == 200
        assert still.json()["filename"] == "safe.png"


def test_rename_video_item_preserves_mp4_extension(tmp_path: Path) -> None:
    init_db()
    ds = create_dataset(DatasetCreate(name="Video Rename", modality="video"))
    fake_video = tmp_path / "clip_raw.mp4"
    fake_video.write_bytes(b"fake-video-bytes")
    now = utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO dataset_items (
                id, dataset_id, source_path, filename, width, height, aspect_ratio,
                bucket_label, caption, tags_json, status, file_size, media_type,
                duration_sec, fps, frame_count, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "vid001",
                ds.id,
                str(fake_video),
                "clip_raw.mp4",
                1280,
                720,
                16 / 9,
                "1280x720",
                "",
                "[]",
                "ready",
                fake_video.stat().st_size,
                "video",
                3.0,
                24.0,
                72,
                now,
            ),
        )

    app = create_app()
    with TestClient(app) as client:
        resp = client.patch(
            f"/api/datasets/{ds.id}/items/vid001",
            json={"filename": "hero_shot_01"},
        )
        assert resp.status_code == 200
        assert resp.json()["filename"] == "hero_shot_01.mp4"


def test_non_sequential_export_uses_renamed_filename(tmp_path: Path) -> None:
    app = create_app()
    with TestClient(app) as client:
        src = _make_png(tmp_path / "IMG_9999.png")
        dataset_id, [item] = _create_dataset_with_images(client, "Export Rename", [src])

        upd = client.patch(
            f"/api/datasets/{dataset_id}/items/{item['id']}",
            json={"filename": "portrait_golden_hour", "caption": "warm sunlight"},
        )
        assert upd.status_code == 200
        assert upd.json()["filename"] == "portrait_golden_hour.png"

    zip_path, _ = export_dataset_to_zip(
        dataset_id,
        DatasetExportRequest(
            format="flat",
            rename_sequential=False,
            include_manifest=False,
            include_trigger=False,
        ),
    )
    try:
        with zipfile.ZipFile(zip_path, "r") as zf:
            names = sorted(zf.namelist())
        assert "portrait_golden_hour.png" in names
        assert "portrait_golden_hour.txt" in names
        assert "IMG_9999.png" not in names
    finally:
        zip_path.unlink(missing_ok=True)
