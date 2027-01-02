from __future__ import annotations

import io
import sqlite3
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend.app import create_app
from backend.config import get_db_path, get_item_variants_dir
from backend.dataset import service
from backend.dataset.workers.upscale_manager import upscale_manager
from backend.dataset.workers.upscale_preview_manager import upscale_preview_manager
from backend.system.storage_migration import reconcile_data_dir_paths


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(tmp_path / "app_data"))
    monkeypatch.setenv("LORA_STUDIO_DISABLE_AUTO_DISCOVERY", "1")
    app = create_app()
    with TestClient(app) as tc:
        yield tc


def _create_dataset_with_image(
    client: TestClient,
    *,
    width: int = 48,
    height: int = 36,
    color: tuple[int, int, int] = (50, 120, 190),
    filename: str = "sample.png",
) -> tuple[str, dict[str, Any]]:
    ds_res = client.post("/api/datasets", json={"name": "Variants Test"})
    assert ds_res.status_code == 201
    ds_id = ds_res.json()["id"]

    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="PNG")
    buf.seek(0)
    up_res = client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[("files", (filename, buf.read(), "image/png"))],
    )
    assert up_res.status_code == 200
    items = up_res.json()["items"]
    assert len(items) == 1
    return ds_id, items[0]


def _wait_preview_terminal(
    client: TestClient, ds_id: str, item_id: str, session_id: str, timeout: float = 15.0
) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        res = client.get(
            f"/api/datasets/{ds_id}/items/{item_id}/upscale-preview/{session_id}/status"
        )
        assert res.status_code == 200
        body = res.json()
        if body["status"] in ("completed", "failed", "cancelled"):
            return body
        time.sleep(0.05)
    raise AssertionError("Timed out waiting for upscale preview session")


def _fake_upscale_save(src_path: Path, dst_path: Path, scale: int) -> None:
    with Image.open(src_path) as img:
        img.resize((img.width * scale, img.height * scale), Image.Resampling.LANCZOS).save(
            dst_path, format="PNG"
        )


def test_batch_upscale_always_runs_from_original_and_keeps_all_variants(
    client: TestClient,
) -> None:
    ds_id, item = _create_dataset_with_image(client, width=40, height=30)
    item_id = item["id"]
    orig_item = service.get_item(ds_id, item_id)
    assert orig_item is not None

    # First batch-style run: model A @ 2x -> 80x60
    base_1 = service.resolve_upscale_base_path(ds_id, orig_item)
    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    stage_1 = vdir / ".staging_a.png"
    _fake_upscale_save(base_1, stage_1, 2)
    ctx_1 = {"model": "realesrgan_x2", "scale": 2, "items": {item_id: stage_1}}
    after_1 = upscale_manager._handle_item_event(ds_id, {"item_id": item_id}, ctx_1)
    assert after_1 is not None
    assert after_1.width == 80
    assert after_1.height == 60
    assert after_1.active_variant_id is not None
    assert after_1.variant_count == 1
    assert after_1.has_original_backup is True

    # Second batch-style run: model B @ 2x MUST upscale from ORIGINAL (40x30 -> 80x60)
    base_2 = service.resolve_upscale_base_path(ds_id, after_1)
    with Image.open(base_2) as base_img:
        assert base_img.size == (40, 30)
    stage_2 = vdir / ".staging_b.png"
    _fake_upscale_save(base_2, stage_2, 2)
    ctx_2 = {"model": "ultrasharp_x4", "scale": 2, "items": {item_id: stage_2}}
    after_2 = upscale_manager._handle_item_event(ds_id, {"item_id": item_id}, ctx_2)
    assert after_2 is not None
    assert after_2.width == 80
    assert after_2.height == 60
    assert after_2.active_variant_id != after_1.active_variant_id
    assert after_2.variant_count == 2

    listed = client.get(f"/api/datasets/{ds_id}/items/{item_id}/variants")
    assert listed.status_code == 200
    body = listed.json()
    assert body["original_width"] == 40
    assert body["original_height"] == 30
    assert len(body["variants"]) == 2
    by_model = {v["model"]: v for v in body["variants"]}
    assert by_model["realesrgan_x2"]["is_active"] is False
    assert by_model["ultrasharp_x4"]["is_active"] is True


def test_preview_persists_all_candidates_across_apply_and_app_restart(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(tmp_path / "app_data"))
    monkeypatch.setenv("LORA_STUDIO_DISABLE_AUTO_DISCOVERY", "1")

    def _fake_single(
        _loop: Any,
        session: Any,
        _candidate_idx: int,
        _model_name: str,
        target_path: Path,
    ) -> tuple[bool, str | None]:
        _fake_upscale_save(session.source_path, target_path, session.status.scale)
        return True, None

    monkeypatch.setattr(upscale_preview_manager, "_run_single_model", _fake_single)

    with TestClient(create_app()) as tc:
        ds_id, item = _create_dataset_with_image(tc, width=32, height=32)
        item_id = item["id"]
        start = tc.post(
            f"/api/datasets/{ds_id}/items/{item_id}/upscale-preview/start",
            json={"models": ["lanczos", "realesrgan_x2"], "scale": 2},
        )
        assert start.status_code == 200
        sid = start.json()["session_id"]
        final = _wait_preview_terminal(tc, ds_id, item_id, sid)
        assert final["status"] == "completed"
        for cand in final["candidates"]:
            assert cand["variant_id"] is not None

        apply_res = tc.post(
            f"/api/datasets/{ds_id}/items/{item_id}/upscale-preview/{sid}/apply",
            json={"model": "lanczos"},
        )
        assert apply_res.status_code == 200
        assert apply_res.json()["variant_count"] == 2

    # Simulate full app restart (cleanup_orphaned_previews runs in lifespan)
    with TestClient(create_app()) as tc2:
        listed = tc2.get(f"/api/datasets/{ds_id}/items/{item_id}/variants")
        assert listed.status_code == 200
        variants = listed.json()["variants"]
        assert len(variants) == 2
        for v in variants:
            img_res = tc2.get(v["image_url"])
            assert img_res.status_code == 200
            with Image.open(io.BytesIO(img_res.content)) as im:
                assert im.size == (64, 64)


def test_activate_switch_and_original_preserve_all_variants(client: TestClient) -> None:
    ds_id, item = _create_dataset_with_image(client, width=40, height=40)
    item_id = item["id"]
    orig_item = service.get_item(ds_id, item_id)
    assert orig_item is not None
    base = service.resolve_upscale_base_path(ds_id, orig_item)

    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    s1 = vdir / ".s1.png"
    s2 = vdir / ".s2.png"
    _fake_upscale_save(base, s1, 2)
    _fake_upscale_save(base, s2, 3)
    v1 = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=s1
    )
    v2 = service.save_item_upscale_variant(
        ds_id, item_id, model="realesrgan_x4", scale=3, rendered_path=s2
    )

    r1 = client.post(f"/api/datasets/{ds_id}/items/{item_id}/variants/{v1.id}/activate")
    assert r1.status_code == 200
    assert r1.json()["width"] == 80
    assert r1.json()["active_variant_id"] == v1.id
    assert r1.json()["variant_count"] == 2

    r2 = client.post(f"/api/datasets/{ds_id}/items/{item_id}/variants/{v2.id}/activate")
    assert r2.status_code == 200
    assert r2.json()["width"] == 120
    assert r2.json()["active_variant_id"] == v2.id
    assert r2.json()["variant_count"] == 2

    r_orig = client.post(f"/api/datasets/{ds_id}/items/{item_id}/variants/original/activate")
    assert r_orig.status_code == 200
    assert r_orig.json()["width"] == 40
    assert r_orig.json()["active_variant_id"] is None
    assert r_orig.json()["variant_count"] == 2


def test_rerun_same_model_scale_replaces_row_and_file(client: TestClient) -> None:
    ds_id, item = _create_dataset_with_image(client, width=30, height=30)
    item_id = item["id"]
    orig_item = service.get_item(ds_id, item_id)
    assert orig_item is not None
    base = service.resolve_upscale_base_path(ds_id, orig_item)

    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    s1 = vdir / ".r1.png"
    _fake_upscale_save(base, s1, 2)
    v1 = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=s1
    )
    old_file = service.resolve_variant_image(ds_id, item_id, v1.id)
    service.activate_item_variant(ds_id, item_id, v1.id)

    s2 = vdir / ".r2.png"
    _fake_upscale_save(base, s2, 2)
    v2 = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=s2
    )
    assert v2.id != v1.id
    assert not old_file.exists()
    updated = service.get_item(ds_id, item_id)
    assert updated is not None
    assert updated.active_variant_id == v2.id
    assert updated.variant_count == 1


def test_delete_active_variant_reverts_to_original_and_prune_inactive(client: TestClient) -> None:
    ds_id, item = _create_dataset_with_image(client, width=32, height=32)
    item_id = item["id"]
    orig_item = service.get_item(ds_id, item_id)
    assert orig_item is not None
    base = service.resolve_upscale_base_path(ds_id, orig_item)

    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    v_ids = []
    for model, scale in (("lanczos", 2), ("realesrgan_x2", 2), ("ultrasharp_x4", 4)):
        tmp = vdir / f".{model}.png"
        _fake_upscale_save(base, tmp, scale)
        v = service.save_item_upscale_variant(
            ds_id, item_id, model=model, scale=scale, rendered_path=tmp
        )
        v_ids.append(v.id)

    service.activate_item_variant(ds_id, item_id, v_ids[1])

    prune_res = client.post(f"/api/datasets/{ds_id}/variants/prune-inactive?item_id={item_id}")
    assert prune_res.status_code == 200
    assert prune_res.json()["deleted_count"] == 2
    assert prune_res.json()["freed_bytes"] > 0

    after_prune = client.get(f"/api/datasets/{ds_id}/items/{item_id}").json()
    assert after_prune["active_variant_id"] == v_ids[1]
    assert after_prune["variant_count"] == 1

    del_active = client.delete(f"/api/datasets/{ds_id}/items/{item_id}/variants/{v_ids[1]}")
    assert del_active.status_code == 200
    assert del_active.json()["active_variant_id"] is None
    assert del_active.json()["width"] == 32
    assert del_active.json()["variant_count"] == 0


def test_transform_on_upscaled_item_clears_stale_variants_and_revert_keeps_them(
    client: TestClient,
) -> None:
    ds_id, item = _create_dataset_with_image(client, width=40, height=20)
    item_id = item["id"]
    orig_item = service.get_item(ds_id, item_id)
    assert orig_item is not None
    base = service.resolve_upscale_base_path(ds_id, orig_item)

    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    tmp = vdir / ".up.png"
    _fake_upscale_save(base, tmp, 2)
    v = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=tmp
    )
    service.activate_item_variant(ds_id, item_id, v.id)

    # revert_original on upscaled item keeps saved variants intact
    rev = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={"operation": "revert_original"},
    )
    assert rev.status_code == 200
    assert rev.json()["width"] == 40
    assert rev.json()["active_variant_id"] is None
    assert rev.json()["variant_count"] == 1

    # Re-activate variant then apply crop -> stale variants are removed cleanly
    service.activate_item_variant(ds_id, item_id, v.id)
    cropped = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={
            "operation": "apply_crop",
            "crop": {"x": 0.0, "y": 0.0, "width": 0.5, "height": 0.5},
        },
    )
    assert cropped.status_code == 200
    assert cropped.json()["width"] == 40
    assert cropped.json()["height"] == 20
    assert cropped.json()["active_variant_id"] is None
    assert cropped.json()["variant_count"] == 0
    assert not vdir.exists()


def test_delete_items_removes_variants_dir_and_preserves_external_original(
    client: TestClient, tmp_path: Path
) -> None:
    ext_dir = tmp_path / "external_photos"
    ext_dir.mkdir()
    ext_img = ext_dir / "ext.png"
    Image.new("RGB", (32, 32), (10, 20, 30)).save(ext_img, format="PNG")

    ds_id = client.post("/api/datasets", json={"name": "External Test"}).json()["id"]
    imp = client.post(
        f"/api/datasets/{ds_id}/import-paths",
        json={"paths": [str(ext_img)]},
    )
    assert imp.status_code == 200
    item_id = imp.json()["items"][0]["id"]
    it = service.get_item(ds_id, item_id)
    assert it is not None

    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    tmp = vdir / ".ext_up.png"
    _fake_upscale_save(service.resolve_upscale_base_path(ds_id, it), tmp, 2)
    v = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=tmp
    )
    service.activate_item_variant(ds_id, item_id, v.id)
    assert vdir.is_dir()

    del_res = client.post(f"/api/datasets/{ds_id}/items/delete", json={"item_ids": [item_id]})
    assert del_res.status_code == 200
    assert not vdir.exists()
    assert ext_img.is_file()


def test_reconcile_data_dir_paths_rebases_variant_paths(client: TestClient, tmp_path: Path) -> None:
    ds_id, item = _create_dataset_with_image(client, width=24, height=24)
    item_id = item["id"]
    it = service.get_item(ds_id, item_id)
    assert it is not None
    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    tmp = vdir / ".rebase.png"
    _fake_upscale_save(service.resolve_upscale_base_path(ds_id, it), tmp, 2)
    v = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=tmp
    )

    old_root = (tmp_path / "app_data").resolve()
    new_root = (tmp_path / "moved_data").resolve()
    conn = sqlite3.connect(get_db_path())
    try:
        updated = reconcile_data_dir_paths(conn, new_root)
        conn.commit()
        assert updated >= 1
        row = conn.execute(
            "SELECT file_path FROM dataset_item_variants WHERE id = ?", (v.id,)
        ).fetchone()
        assert row is not None
        assert str(row[0]).startswith(str(new_root))
        assert not str(row[0]).startswith(str(old_root))
    finally:
        conn.close()


def test_variant_routes_reject_path_traversal(client: TestClient) -> None:
    ds_id, item = _create_dataset_with_image(client, width=24, height=24)
    item_id = item["id"]
    bad = client.get(f"/api/datasets/{ds_id}/items/{item_id}/variants/..%5Cevil/image")
    assert bad.status_code in (400, 404)
    bad_del = client.delete(f"/api/datasets/{ds_id}/items/{item_id}/variants/..%5Cevil")
    assert bad_del.status_code in (400, 404)


def test_crop_then_upscale_compare_original_and_full_revert(client: TestClient) -> None:
    ds_id, item = _create_dataset_with_image(client, width=40, height=40)
    item_id = item["id"]

    # Crop 40x40 -> 20x20
    crop_res = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={
            "operation": "apply_crop",
            "crop": {"x": 0.25, "y": 0.25, "width": 0.5, "height": 0.5},
        },
    )
    assert crop_res.status_code == 200
    cropped = crop_res.json()
    assert cropped["width"] == 20
    assert cropped["height"] == 20
    edited_source = Path(cropped["source_path"]).resolve()
    orig_backup = Path(cropped["original_path"]).resolve()
    assert edited_source.is_file()
    assert orig_backup.is_file()

    # Upscale cropped image 2x -> 40x40 and activate
    cropped_item = service.get_item(ds_id, item_id)
    assert cropped_item is not None
    base_path = service.resolve_upscale_base_path(ds_id, cropped_item)
    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    staged = vdir / ".cropped_up.png"
    _fake_upscale_save(base_path, staged, 2)
    variant = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=staged
    )
    activated = client.post(f"/api/datasets/{ds_id}/items/{item_id}/variants/{variant.id}/activate")
    assert activated.status_code == 200
    assert activated.json()["width"] == 40
    assert activated.json()["height"] == 40
    assert activated.json()["active_variant_id"] == variant.id

    # Previously edited file outside variants/ and originals/ must not be orphaned
    if edited_source != orig_backup and not edited_source.is_relative_to(vdir.resolve()):
        assert not edited_source.exists()

    # Compare endpoint exposes cropped 20x20 base image as Original
    listed = client.get(f"/api/datasets/{ds_id}/items/{item_id}/variants")
    assert listed.status_code == 200
    body = listed.json()
    assert body["original_width"] == 20
    assert body["original_height"] == 20
    assert body["original_url"] == f"/api/datasets/{ds_id}/items/{item_id}/variants/base/image"

    base_img_res = client.get(body["original_url"])
    assert base_img_res.status_code == 200
    with Image.open(io.BytesIO(base_img_res.content)) as im:
        assert im.size == (20, 20)

    # Selecting Original in Upscale Compare preserves crop (20x20), backup, and variants
    use_orig = client.post(f"/api/datasets/{ds_id}/items/{item_id}/variants/original/activate")
    assert use_orig.status_code == 200
    orig_body = use_orig.json()
    assert orig_body["width"] == 20
    assert orig_body["height"] == 20
    assert orig_body["active_variant_id"] is None
    assert orig_body["has_original_backup"] is True
    assert orig_body["variant_count"] == 1

    # Revert Original performs full revert back to pre-crop 40x40 and cleans variants + _base.*
    rev = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={"operation": "revert_original"},
    )
    assert rev.status_code == 200
    rev_body = rev.json()
    assert rev_body["width"] == 40
    assert rev_body["height"] == 40
    assert rev_body["active_variant_id"] is None
    assert rev_body["has_original_backup"] is False
    assert rev_body["variant_count"] == 0
    assert not vdir.exists()


@pytest.mark.parametrize("external", [False, True])
def test_revert_original_directly_from_cropped_and_upscaled_active_variant(
    client: TestClient, tmp_path: Path, external: bool
) -> None:
    ext_img: Path | None = None
    if external:
        ext_dir = tmp_path / "ext_revert"
        ext_dir.mkdir()
        ext_img = ext_dir / "ext.png"
        Image.new("RGB", (40, 40), (20, 140, 80)).save(ext_img, format="PNG")
        ds_id = client.post("/api/datasets", json={"name": "Ext Revert Test"}).json()["id"]
        imp = client.post(f"/api/datasets/{ds_id}/import-paths", json={"paths": [str(ext_img)]})
        assert imp.status_code == 200
        item_id = imp.json()["items"][0]["id"]
    else:
        ds_id, item = _create_dataset_with_image(client, width=40, height=40)
        item_id = item["id"]

    crop_res = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={
            "operation": "apply_crop",
            "crop": {"x": 0.25, "y": 0.25, "width": 0.5, "height": 0.5},
        },
    )
    assert crop_res.status_code == 200
    assert crop_res.json()["width"] == 20

    cropped_item = service.get_item(ds_id, item_id)
    assert cropped_item is not None
    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    staged = vdir / ".direct_revert_up.png"
    _fake_upscale_save(service.resolve_upscale_base_path(ds_id, cropped_item), staged, 2)
    variant = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=staged
    )
    service.activate_item_variant(ds_id, item_id, variant.id)

    # Call revert_original directly while variant is still active
    rev = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={"operation": "revert_original"},
    )
    assert rev.status_code == 200
    body = rev.json()
    assert body["width"] == 40
    assert body["height"] == 40
    assert body["active_variant_id"] is None
    assert body["has_original_backup"] is False
    assert body["variant_count"] == 0
    assert Path(body["source_path"]).is_file()
    assert not vdir.exists()

    img_res = client.get(f"/api/datasets/{ds_id}/items/{item_id}/image")
    assert img_res.status_code == 200
    with Image.open(io.BytesIO(img_res.content)) as im:
        assert im.size == (40, 40)

    if ext_img is not None:
        assert ext_img.is_file()


def test_delete_last_variant_after_crop_preserves_crop_and_removes_base_snapshot(
    client: TestClient,
) -> None:
    ds_id, item = _create_dataset_with_image(client, width=40, height=40)
    item_id = item["id"]

    crop_res = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={
            "operation": "apply_crop",
            "crop": {"x": 0.25, "y": 0.25, "width": 0.5, "height": 0.5},
        },
    )
    assert crop_res.status_code == 200

    cropped_item = service.get_item(ds_id, item_id)
    assert cropped_item is not None
    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    staged = vdir / ".last_var.png"
    _fake_upscale_save(service.resolve_upscale_base_path(ds_id, cropped_item), staged, 2)
    variant = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=staged
    )
    service.activate_item_variant(ds_id, item_id, variant.id)

    del_res = client.delete(f"/api/datasets/{ds_id}/items/{item_id}/variants/{variant.id}")
    assert del_res.status_code == 200
    body = del_res.json()
    assert body["width"] == 20
    assert body["height"] == 20
    assert body["active_variant_id"] is None
    assert body["has_original_backup"] is True
    assert body["variant_count"] == 0
    assert not vdir.exists()

    # Also verify prune-inactive cleans _base.* when 0 variants remain
    item_after = service.get_item(ds_id, item_id)
    assert item_after is not None
    staged2 = vdir / ".prune_var.png"
    _fake_upscale_save(service.resolve_upscale_base_path(ds_id, item_after), staged2, 2)
    v2 = service.save_item_upscale_variant(
        ds_id, item_id, model="realesrgan_x2", scale=2, rendered_path=staged2
    )
    service.activate_item_variant(ds_id, item_id, v2.id)
    client.post(f"/api/datasets/{ds_id}/items/{item_id}/variants/original/activate")
    prune_res = client.post(f"/api/datasets/{ds_id}/variants/prune-inactive?item_id={item_id}")
    assert prune_res.status_code == 200
    assert prune_res.json()["deleted_count"] == 1
    assert not vdir.exists()


def test_transform_active_variant_with_missing_external_original_preserves_backup(
    client: TestClient, tmp_path: Path
) -> None:
    ext_dir = tmp_path / "ext_missing"
    ext_dir.mkdir()
    ext_img = ext_dir / "ext.png"
    Image.new("RGB", (32, 24), (80, 90, 200)).save(ext_img, format="PNG")

    ds_id = client.post("/api/datasets", json={"name": "Missing External"}).json()["id"]
    imp = client.post(f"/api/datasets/{ds_id}/import-paths", json={"paths": [str(ext_img)]})
    assert imp.status_code == 200
    item_id = imp.json()["items"][0]["id"]
    it = service.get_item(ds_id, item_id)
    assert it is not None

    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    staged = vdir / ".ext_missing_up.png"
    _fake_upscale_save(service.resolve_upscale_base_path(ds_id, it), staged, 2)
    v = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=staged
    )
    service.activate_item_variant(ds_id, item_id, v.id)

    # Simulate user moving/deleting external original
    ext_img.unlink()

    rot = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={"operation": "rotate_cw"},
    )
    assert rot.status_code == 200
    body = rot.json()
    assert body["width"] == 48
    assert body["height"] == 64
    assert body["has_original_backup"] is True
    assert Path(body["original_path"]).is_file()

    orig_res = client.get(f"/api/datasets/{ds_id}/items/{item_id}/original")
    assert orig_res.status_code == 200
    with Image.open(io.BytesIO(orig_res.content)) as im:
        assert im.size == (64, 48)


def test_list_variants_on_cropped_item_without_variants_uses_cropped_dimensions(
    client: TestClient,
) -> None:
    ds_id, item = _create_dataset_with_image(client, width=40, height=40)
    item_id = item["id"]

    crop_res = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={
            "operation": "apply_crop",
            "crop": {"x": 0.25, "y": 0.25, "width": 0.5, "height": 0.5},
        },
    )
    assert crop_res.status_code == 200
    cropped = crop_res.json()

    listed = client.get(f"/api/datasets/{ds_id}/items/{item_id}/variants")
    assert listed.status_code == 200
    body = listed.json()
    assert body["original_width"] == 20
    assert body["original_height"] == 20
    assert body["original_url"] == cropped["image_url"]


def _build_quadrant_image(width: int = 40, height: int = 20) -> Image.Image:
    img = Image.new("RGB", (width, height))
    px = img.load()
    assert px is not None
    hw, hh = width // 2, height // 2
    for y in range(height):
        for x in range(width):
            if y < hh and x < hw:
                px[x, y] = (255, 0, 0)  # TL: red
            elif y < hh:
                px[x, y] = (0, 255, 0)  # TR: green
            elif x < hw:
                px[x, y] = (0, 0, 255)  # BL: blue
            else:
                px[x, y] = (255, 255, 0)  # BR: yellow
    return img


def _expected_quadrant_transform(img: Image.Image, operation: str) -> Image.Image:
    if operation == "rotate_cw":
        return img.transpose(Image.Transpose.ROTATE_270)
    if operation == "rotate_ccw":
        return img.transpose(Image.Transpose.ROTATE_90)
    if operation == "flip_horizontal":
        return img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if operation == "flip_vertical":
        return img.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    raise ValueError(f"Unsupported operation: {operation}")


def _corners(img: Image.Image) -> tuple[Any, Any, Any, Any]:
    w, h = img.size
    return (
        img.getpixel((1, 1)),
        img.getpixel((w - 2, 1)),
        img.getpixel((1, h - 2)),
        img.getpixel((w - 2, h - 2)),
    )


def _save_nearest_upscale(src_path: Path, dst_path: Path, scale: int) -> None:
    with Image.open(src_path) as img:
        img.resize((img.width * scale, img.height * scale), Image.Resampling.NEAREST).save(
            dst_path, format="PNG"
        )


@pytest.mark.parametrize(
    "operation",
    ["rotate_cw", "rotate_ccw", "flip_horizontal", "flip_vertical"],
)
@pytest.mark.parametrize("activate_first", [False, True])
def test_orientation_transforms_keep_base_and_all_variants_pixel_aligned(
    client: TestClient,
    operation: str,
    activate_first: bool,
) -> None:
    ds_res = client.post("/api/datasets", json={"name": "Sync Transform Test"})
    assert ds_res.status_code == 201
    ds_id = ds_res.json()["id"]

    orig_img = _build_quadrant_image(40, 20)
    buf = io.BytesIO()
    orig_img.save(buf, format="PNG")
    buf.seek(0)
    up_res = client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[("files", ("quad.png", buf.read(), "image/png"))],
    )
    assert up_res.status_code == 200
    item_id = up_res.json()["items"][0]["id"]

    it = service.get_item(ds_id, item_id)
    assert it is not None
    base_path = service.resolve_upscale_base_path(ds_id, it)
    vdir = get_item_variants_dir(ds_id, item_id, create=True)
    s1 = vdir / ".v1.png"
    s2 = vdir / ".v2.png"
    _save_nearest_upscale(base_path, s1, 2)
    _save_nearest_upscale(base_path, s2, 4)
    v1 = service.save_item_upscale_variant(
        ds_id, item_id, model="lanczos", scale=2, rendered_path=s1
    )
    v2 = service.save_item_upscale_variant(
        ds_id, item_id, model="realesrgan_x4", scale=4, rendered_path=s2
    )
    if activate_first:
        service.activate_item_variant(ds_id, item_id, v1.id)

    expected_base = _expected_quadrant_transform(orig_img, operation)
    expected_w, expected_h = expected_base.size
    expected_corners = _corners(expected_base)
    orig_corners = _corners(orig_img)

    tr = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={"operation": operation},
    )
    assert tr.status_code == 200
    tr_body = tr.json()
    assert tr_body["variant_count"] == 2
    assert tr_body["active_variant_id"] == (v1.id if activate_first else None)

    listed = client.get(f"/api/datasets/{ds_id}/items/{item_id}/variants")
    assert listed.status_code == 200
    v_body = listed.json()
    assert v_body["original_width"] == expected_w
    assert v_body["original_height"] == expected_h
    assert len(v_body["variants"]) == 2

    base_res = client.get(v_body["original_url"])
    assert base_res.status_code == 200
    with Image.open(io.BytesIO(base_res.content)) as im:
        assert im.size == (expected_w, expected_h)
        assert _corners(im) == expected_corners

    for v in v_body["variants"]:
        exp_vw = expected_w * v["scale"]
        exp_vh = expected_h * v["scale"]
        assert v["width"] == exp_vw
        assert v["height"] == exp_vh
        img_res = client.get(v["image_url"])
        assert img_res.status_code == 200
        with Image.open(io.BytesIO(img_res.content)) as im:
            assert im.size == (exp_vw, exp_vh)
            assert _corners(im) == expected_corners

    active_res = client.get(f"/api/datasets/{ds_id}/items/{item_id}/image")
    assert active_res.status_code == 200
    with Image.open(io.BytesIO(active_res.content)) as im:
        assert _corners(im) == expected_corners

    untouched_orig_res = client.get(f"/api/datasets/{ds_id}/items/{item_id}/original")
    assert untouched_orig_res.status_code == 200
    with Image.open(io.BytesIO(untouched_orig_res.content)) as im:
        assert im.size == (40, 20)
        assert _corners(im) == orig_corners

    # Switching to v2, then back to original, and generating a 3rd variant stays aligned
    act_v2 = client.post(f"/api/datasets/{ds_id}/items/{item_id}/variants/{v2.id}/activate")
    assert act_v2.status_code == 200
    assert act_v2.json()["width"] == expected_w * 4
    assert act_v2.json()["height"] == expected_h * 4

    act_orig = client.post(f"/api/datasets/{ds_id}/items/{item_id}/variants/original/activate")
    assert act_orig.status_code == 200
    assert act_orig.json()["width"] == expected_w
    assert act_orig.json()["height"] == expected_h

    it_after = service.get_item(ds_id, item_id)
    assert it_after is not None
    next_base = service.resolve_upscale_base_path(ds_id, it_after)
    s3 = vdir / ".v3.png"
    _save_nearest_upscale(next_base, s3, 2)
    v3 = service.save_item_upscale_variant(
        ds_id, item_id, model="ultrasharp_x4", scale=2, rendered_path=s3
    )
    assert (v3.width, v3.height) == (expected_w * 2, expected_h * 2)
    with Image.open(service.resolve_variant_image(ds_id, item_id, v3.id)) as im:
        assert _corners(im) == expected_corners

    # revert_original restores untouched original 40x20 and clears all variants
    rev = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={"operation": "revert_original"},
    )
    assert rev.status_code == 200
    rev_body = rev.json()
    assert rev_body["width"] == 40
    assert rev_body["height"] == 20
    assert rev_body["active_variant_id"] is None
    assert rev_body["has_original_backup"] is False
    assert rev_body["variant_count"] == 0
    assert not vdir.exists()
    rev_img = client.get(f"/api/datasets/{ds_id}/items/{item_id}/image")
    assert rev_img.status_code == 200
    with Image.open(io.BytesIO(rev_img.content)) as im:
        assert im.size == (40, 20)
        assert _corners(im) == orig_corners


def test_preview_session_syncs_on_rotate_and_discards_on_crop(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def _fake_single(
        _loop: Any,
        session: Any,
        _candidate_idx: int,
        _model_name: str,
        target_path: Path,
    ) -> tuple[bool, str | None]:
        _fake_upscale_save(session.source_path, target_path, session.status.scale)
        return True, None

    monkeypatch.setattr(upscale_preview_manager, "_run_single_model", _fake_single)

    ds_id, item = _create_dataset_with_image(client, width=40, height=20)
    item_id = item["id"]

    start = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/upscale-preview/start",
        json={"models": ["lanczos", "realesrgan_x2"], "scale": 2},
    )
    assert start.status_code == 200
    sid = start.json()["session_id"]
    final = _wait_preview_terminal(client, ds_id, item_id, sid)
    assert final["status"] == "completed"

    active_before = client.get(f"/api/datasets/{ds_id}/items/{item_id}/upscale-preview/active")
    assert active_before.status_code == 200
    ab = active_before.json()
    assert ab["original_width"] == 40
    assert ab["original_height"] == 20
    assert [(c["width"], c["height"]) for c in ab["candidates"]] == [(80, 40), (80, 40)]

    rot = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={"operation": "rotate_cw"},
    )
    assert rot.status_code == 200
    assert rot.json()["variant_count"] == 2

    active_after = client.get(f"/api/datasets/{ds_id}/items/{item_id}/upscale-preview/active")
    assert active_after.status_code == 200
    aa = active_after.json()
    assert aa is not None
    assert aa["original_width"] == 20
    assert aa["original_height"] == 40
    assert [(c["width"], c["height"]) for c in aa["candidates"]] == [(40, 80), (40, 80)]

    crop = client.post(
        f"/api/datasets/{ds_id}/items/{item_id}/transform",
        json={
            "operation": "apply_crop",
            "crop": {"x": 0.0, "y": 0.0, "width": 0.5, "height": 0.5},
        },
    )
    assert crop.status_code == 200
    assert crop.json()["variant_count"] == 0

    active_after_crop = client.get(f"/api/datasets/{ds_id}/items/{item_id}/upscale-preview/active")
    assert active_after_crop.status_code == 200
    assert active_after_crop.json() is None
