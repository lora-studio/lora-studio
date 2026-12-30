from __future__ import annotations

import io
import json
import sqlite3
import time
import zipfile
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend.app import create_app
from backend.config import get_db_path
from backend.dataset.trigger_utils import (
    compose_caption,
    compose_prompt,
    strip_leading_trigger_segment,
)
from backend.db import init_db
from backend.runners.ai_toolkit.config_builder import (
    build_ai_toolkit_yaml,
    export_dataset_for_training,
)
from backend.runners.compare.defaults import default_prompts_for_job
from backend.runners.schemas import TrainingConfig, TrainingJob


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(tmp_path / "app_data"))
    init_db()
    with TestClient(create_app()) as test_client:
        yield test_client


def _png_bytes(color: tuple[int, int, int] = (90, 120, 160)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color).save(buf, format="PNG")
    return buf.getvalue()


def test_common_word_trigger_safety() -> None:
    # Substring and prefix bugs must not trigger on "me"
    assert (
        compose_caption("a woman looking at me near a camera", "me")
        == "me, a woman looking at me near a camera"
    )
    assert compose_caption("Medium shot of a woman", "me") == "me, Medium shot of a woman"
    # Idempotent when trigger is already a complete leading or trailing segment
    assert compose_caption("me, a woman looking at me", "me") == "me, a woman looking at me"
    assert compose_caption("a woman looking at me, me", "me") == "a woman looking at me, me"
    # Stripping only removes exact leading "<trigger>, <rest>"
    assert (
        strip_leading_trigger_segment("me, a woman looking at me", "me") == "a woman looking at me"
    )
    assert strip_leading_trigger_segment("Medium shot", "me") == "Medium shot"
    assert strip_leading_trigger_segment("me", "me") == "me"


def test_inline_trigger_placeholder_composition() -> None:
    cap = "A candid portrait of [trigger] in a cafe"
    assert compose_caption(cap, "ohwx") == "A candid portrait of ohwx in a cafe"
    assert compose_caption(cap, "sks_new") == "A candid portrait of sks_new in a cafe"
    assert compose_caption(cap, "ohwx", include_trigger=False) == "A candid portrait of in a cafe"
    assert compose_caption(cap, "") == "A candid portrait of in a cafe"
    assert compose_prompt("close-up camera frame", "me") == "me, close-up camera frame"
    assert compose_prompt("portrait of [trigger] outdoors", "ohwx") == "portrait of ohwx outdoors"


def test_batch_remove_does_not_corrupt_mid_sentence_trigger(client: TestClient) -> None:
    ds_id = client.post("/api/datasets", json={"name": "Safe Remove", "trigger_word": "me"}).json()[
        "id"
    ]
    items = client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[
            ("files", ("a.png", _png_bytes((10, 20, 30)), "image/png")),
            ("files", ("b.png", _png_bytes((40, 50, 60)), "image/png")),
        ],
    ).json()["items"]
    by_name = {it["filename"]: it["id"] for it in items}

    client.patch(
        f"/api/datasets/{ds_id}/items/{by_name['a.png']}",
        json={"caption": "a woman looking at me near a camera"},
    )
    client.patch(
        f"/api/datasets/{ds_id}/items/{by_name['b.png']}",
        json={"caption": "me, a woman looking at me"},
    )

    rem = client.post(
        f"/api/datasets/{ds_id}/batch/trigger-word",
        json={"action": "remove", "trigger_word": "me"},
    )
    assert rem.status_code == 200
    assert rem.json()["updated_count"] == 1

    a = client.get(f"/api/datasets/{ds_id}/items/{by_name['a.png']}").json()
    b = client.get(f"/api/datasets/{ds_id}/items/{by_name['b.png']}").json()
    assert a["caption"] == "a woman looking at me near a camera"
    assert b["caption"] == "a woman looking at me"


def test_edit_trigger_updates_exports_without_mutating_captions(
    client: TestClient, tmp_path: Path
) -> None:
    ds_id = client.post(
        "/api/datasets", json={"name": "Dynamic Trigger", "trigger_word": "me"}
    ).json()["id"]
    item = client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[("files", ("portrait.png", _png_bytes(), "image/png"))],
    ).json()["items"][0]

    # Run heuristic autotag — stored caption must remain clean (no "me, " prefix)
    start = client.post(
        f"/api/datasets/{ds_id}/autotag/start",
        json={"model": "heuristic", "overwrite_existing": True, "trigger_word": "me"},
    )
    assert start.status_code == 200
    for _ in range(40):
        st = client.get(f"/api/datasets/{ds_id}/autotag/status").json()
        if st["status"] in ("completed", "failed"):
            break
        time.sleep(0.05)
    assert st["status"] == "completed"

    tagged = client.get(f"/api/datasets/{ds_id}/items/{item['id']}").json()
    assert not tagged["caption"].lower().startswith("me,")

    # Set clean prose caption and update dataset trigger word
    prose = "a portrait looking at me in soft light"
    client.patch(f"/api/datasets/{ds_id}/items/{item['id']}", json={"caption": prose})
    patch_ds = client.patch(f"/api/datasets/{ds_id}", json={"trigger_word": "sks_v2"})
    assert patch_ds.status_code == 200

    # Stored caption is unchanged
    after_ds_patch = client.get(f"/api/datasets/{ds_id}/items/{item['id']}").json()
    assert after_ds_patch["caption"] == prose

    # Training export and ZIP export dynamically apply the new trigger
    export_dir = tmp_path / "train_export"
    count = export_dataset_for_training(ds_id, export_dir, trigger_word="sks_v2")
    assert count == 1
    txt_file = next(export_dir.glob("*.txt"))
    assert txt_file.read_text(encoding="utf-8") == f"sks_v2, {prose}"

    zip_res = client.post(
        f"/api/datasets/{ds_id}/export/zip",
        json={"format": "flat", "include_manifest": False},
    )
    assert zip_res.status_code == 200
    with zipfile.ZipFile(io.BytesIO(zip_res.content)) as zf:
        assert zf.read("portrait.txt").decode("utf-8") == f"sks_v2, {prose}"


def test_per_item_include_trigger_batch_toggle_undo_and_filter(
    client: TestClient, tmp_path: Path
) -> None:
    ds_id = client.post("/api/datasets", json={"name": "Opt Out", "trigger_word": "ohwx"}).json()[
        "id"
    ]
    items = client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[
            ("files", ("a.png", _png_bytes((10, 20, 30)), "image/png")),
            ("files", ("b.png", _png_bytes((40, 50, 60)), "image/png")),
        ],
    ).json()["items"]
    by_name = {it["filename"]: it["id"] for it in items}
    client.patch(
        f"/api/datasets/{ds_id}/items/{by_name['a.png']}",
        json={"caption": "studio portrait"},
    )
    client.patch(
        f"/api/datasets/{ds_id}/items/{by_name['b.png']}",
        json={"caption": "plain background", "include_trigger": False},
    )

    # Filter & analytics
    filtered = client.get(
        f"/api/datasets/{ds_id}/items", params={"quality_filter": "trigger_disabled"}
    ).json()
    assert [it["filename"] for it in filtered] == ["b.png"]
    analytics = client.get(f"/api/datasets/{ds_id}/analytics").json()
    assert analytics["captions"]["trigger_disabled_count"] == 1

    # Export omits trigger only for b.png
    export_dir = tmp_path / "opt_out_export"
    export_dataset_for_training(ds_id, export_dir, trigger_word="ohwx")
    contents = {p.name: p.read_text(encoding="utf-8") for p in export_dir.glob("*.txt")}
    assert any(val == "ohwx, studio portrait" for val in contents.values())
    assert any(val == "plain background" for val in contents.values())

    # Batch toggle all to False, then undo
    batch = client.post(
        f"/api/datasets/{ds_id}/batch/include-trigger",
        json={"include_trigger": False},
    )
    assert batch.status_code == 200
    assert batch.json()["updated_count"] == 1
    assert batch.json()["can_undo"] is True

    a_disabled = client.get(f"/api/datasets/{ds_id}/items/{by_name['a.png']}").json()
    assert a_disabled["include_trigger"] is False

    undo = client.post(f"/api/datasets/{ds_id}/batch/undo")
    assert undo.status_code == 200
    assert undo.json()["updated_count"] == 1
    a_restored = client.get(f"/api/datasets/{ds_id}/items/{by_name['a.png']}").json()
    assert a_restored["include_trigger"] is True


def test_one_time_separate_trigger_migration(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(tmp_path / "mig_data"))
    init_db()
    db_path = get_db_path()
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("DELETE FROM app_settings WHERE key = 'migration_separate_trigger_v1'")
        conn.execute(
            "INSERT INTO datasets (id, name, description, trigger_word, target_resolution, "
            "modality, created_at, updated_at) "
            "VALUES ('ds1', 'Mig DS', '', 'me', 1024, 'image', '2026-01-01', '2026-01-01')"
        )
        rows = [
            ("i1", "me, portrait looking at me"),
            ("i2", "Medium shot of subject"),
            ("i3", "me"),
        ]
        for item_id, caption in rows:
            conn.execute(
                "INSERT INTO dataset_items (id, dataset_id, source_path, filename, width, height, "
                "aspect_ratio, bucket_label, caption, tags_json, status, file_size, created_at) "
                "VALUES (?, 'ds1', '/tmp/x.png', 'x.png', 512, 512, 1.0, '512x512', ?, '[]', "
                "'tagged', 10, '2026-01-01')",
                (item_id, caption),
            )
        conn.commit()
    finally:
        conn.close()

    init_db()
    init_db()  # idempotent re-run

    conn = sqlite3.connect(db_path)
    try:
        got = {
            row[0]: row[1]
            for row in conn.execute("SELECT id, caption FROM dataset_items").fetchall()
        }
    finally:
        conn.close()

    assert got["i1"] == "portrait looking at me"
    assert got["i2"] == "Medium shot of subject"
    assert got["i3"] == "me"


def test_manifest_v2_round_trip_preserves_include_trigger(client: TestClient) -> None:
    ds_id = client.post(
        "/api/datasets", json={"name": "Round Trip", "trigger_word": "rtok"}
    ).json()["id"]
    item = client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[("files", ("bg.png", _png_bytes(), "image/png"))],
    ).json()["items"][0]
    client.patch(
        f"/api/datasets/{ds_id}/items/{item['id']}",
        json={"caption": "empty room", "include_trigger": False},
    )

    zip_res = client.post(
        f"/api/datasets/{ds_id}/export/zip",
        json={"format": "flat", "include_manifest": True},
    )
    assert zip_res.status_code == 200
    with zipfile.ZipFile(io.BytesIO(zip_res.content)) as zf:
        manifest = json.loads(zf.read("lora_studio_manifest.json").decode("utf-8"))
        assert manifest["schema_version"] == 2
        assert manifest["items"][0]["caption"] == "empty room"
        assert manifest["items"][0]["include_trigger"] is False

    imp = client.post(
        "/api/datasets/import-collection",
        files=[("files", ("round_trip.zip", zip_res.content, "application/zip"))],
    )
    assert imp.status_code == 201
    imported_ds_id = imp.json()["dataset"]["id"]
    imported_items = client.get(f"/api/datasets/{imported_ds_id}/items").json()
    assert len(imported_items) == 1
    assert imported_items[0]["caption"] == "empty room"
    assert imported_items[0]["include_trigger"] is False


def test_sample_prompts_compose_with_word_boundary_and_placeholder(tmp_path: Path) -> None:
    cfg = TrainingConfig(
        dataset_id="ds_x",
        name="prompt_test",
        base_model="sdxl",
        trigger_word="me",
        sample_prompts=[
            "close-up camera frame",
            "portrait of [trigger] outdoors",
        ],
    )
    yaml_res = build_ai_toolkit_yaml(cfg, str(tmp_path / "ds"), str(tmp_path / "out"))
    assert "me, close-up camera frame" in yaml_res.yaml_content
    assert "portrait of me outdoors" in yaml_res.yaml_content

    job = TrainingJob(
        id="job1",
        dataset_id="ds_x",
        name="prompt_test",
        base_model="sdxl",
        status="completed",
        config=cfg,
        yaml_config="",
        work_dir="",
        created_at="2026-01-01T00:00:00Z",
    )
    assert default_prompts_for_job(job) == [
        "me, close-up camera frame",
        "portrait of me outdoors",
    ]
