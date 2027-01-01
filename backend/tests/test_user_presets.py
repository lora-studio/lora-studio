from __future__ import annotations

from fastapi.testclient import TestClient


def test_user_presets_crud_and_scope_isolation(api_client: TestClient) -> None:
    client = api_client
    res = client.get("/api/system/presets")
    assert res.status_code == 200
    assert res.json()["presets"] == []

    created_res = client.post(
        "/api/system/presets/autotag",
        json={
            "name": "My Portrait Preset",
            "description": "Custom portrait caption prompt",
            "config": {
                "model": "qwen25vl3b",
                "quantization": "4bit",
                "promptStyle": "detailed",
                "customPrompt": "Describe subject lighting and pose.",
            },
        },
    )
    assert created_res.status_code == 201
    created = created_res.json()
    assert created["id"].startswith("custom_")
    assert created["scope"] == "autotag"
    assert created["is_builtin_override"] is False
    assert created["name"] == "My Portrait Preset"

    # Filtered listing returns only matching scope
    assert len(client.get("/api/system/presets?scope=autotag").json()["presets"]) == 1
    assert client.get("/api/system/presets?scope=upscale").json()["presets"] == []

    # Update custom preset
    updated_res = client.patch(
        f"/api/system/presets/autotag/{created['id']}",
        json={
            "name": "Updated Portrait",
            "config": {
                "model": "qwen25vl",
                "quantization": "bf16",
                "promptStyle": "concise",
            },
        },
    )
    assert updated_res.status_code == 200
    updated = updated_res.json()
    assert updated["name"] == "Updated Portrait"
    assert updated["description"] == "Custom portrait caption prompt"
    assert updated["config"]["model"] == "qwen25vl"
    assert updated["created_at"] == created["created_at"]

    # Delete custom preset
    del_res = client.delete(f"/api/system/presets/autotag/{created['id']}")
    assert del_res.status_code == 204
    assert client.get("/api/system/presets?scope=autotag").json()["presets"] == []

    # Deleting or patching missing preset returns 404
    assert client.delete(f"/api/system/presets/autotag/{created['id']}").status_code == 404
    assert (
        client.patch(
            f"/api/system/presets/autotag/{created['id']}",
            json={"name": "Nope"},
        ).status_code
        == 404
    )


def test_user_presets_builtin_override_and_same_id_across_scopes(api_client: TestClient) -> None:
    client = api_client
    first_res = client.put(
        "/api/system/presets/autotag/style",
        json={
            "name": "Art Style (Custom)",
            "description": "My custom style prompt",
            "is_builtin_override": True,
            "config": {"model": "qwen25vl", "customPrompt": "No style terms."},
        },
    )
    assert first_res.status_code == 200
    first = first_res.json()
    assert first["id"] == "style"
    assert first["is_builtin_override"] is True

    # Same ID in a different scope does not collide
    second_res = client.put(
        "/api/system/presets/training/style",
        json={
            "name": "Training Style",
            "description": "Training preset with same ID",
            "is_builtin_override": True,
            "config": {"modality": "image", "overrides": {"lora_rank": 32}},
        },
    )
    assert second_res.status_code == 200
    assert second_res.json()["scope"] == "training"

    # Re-upsert preserves created_at
    reupsert_res = client.put(
        "/api/system/presets/autotag/style",
        json={
            "name": "Art Style v2",
            "description": "Updated override",
            "is_builtin_override": True,
            "config": {"model": "qwen25vl3b", "customPrompt": "Updated."},
        },
    )
    assert reupsert_res.status_code == 200
    reupsert = reupsert_res.json()
    assert reupsert["created_at"] == first["created_at"]
    assert reupsert["name"] == "Art Style v2"

    # Deleting override in autotag does not affect training
    assert client.delete("/api/system/presets/autotag/style").status_code == 204
    assert client.get("/api/system/presets?scope=autotag").json()["presets"] == []
    assert len(client.get("/api/system/presets?scope=training").json()["presets"]) == 1


def test_user_presets_validation_errors(api_client: TestClient) -> None:
    client = api_client
    # Blank name
    assert (
        client.post(
            "/api/system/presets/upscale",
            json={"name": "   ", "config": {}},
        ).status_code
        == 422
    )

    # Invalid preset ID (path traversal / spaces)
    assert (
        client.put(
            "/api/system/presets/upscale/..bad",
            json={"name": "Bad", "config": {}},
        ).status_code
        == 400
    )
    assert (
        client.put(
            "/api/system/presets/upscale/bad id",
            json={"name": "Bad", "config": {}},
        ).status_code
        == 400
    )

    # Oversized config (>32 KiB)
    assert (
        client.post(
            "/api/system/presets/upscale",
            json={"name": "Huge", "config": {"blob": "x" * 40_000}},
        ).status_code
        == 422
    )
