from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.db import get_conn, init_db
from backend.runners.catalog.registry import (
    get_base_models,
    get_community_presets,
    invalidate_base_models_cache,
)
from backend.runners.catalog.registry_sync import (
    delete_custom_catalog_pack,
    get_catalog_status,
    import_custom_catalog_pack,
    sync_remote_catalog,
)
from backend.system.schemas import DEFAULT_MODEL_REGISTRY_URL, AppSettingsUpdate
from backend.system.settings import get_app_settings, update_app_settings


@pytest.fixture
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    data_dir = tmp_path / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(data_dir))
    init_db()
    invalidate_base_models_cache()
    yield data_dir
    invalidate_base_models_cache()


class _FakeHttpResponse(io.BytesIO):
    def __init__(self, body: bytes, etag: str | None = None) -> None:
        super().__init__(body)
        self.headers = {"ETag": etag} if etag else {}

    def __enter__(self) -> _FakeHttpResponse:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()


def _sample_preset(
    preset_id: str = "moss-image-8gb",
    *,
    schema_version: int = 1,
    name: str = "MOSS-Image SFT (8 GB VRAM)",
    modality: str = "image",
    target_models: list[str] | None = None,
    target_groups: list[str] | None = None,
    recommended_vram_gb: int = 8,
    steps: int = 1200,
) -> dict[str, Any]:
    return {
        "schema_version": schema_version,
        "id": preset_id,
        "name": name,
        "description": "Low-VRAM preset tuned for 8 GB GPUs.",
        "modality": modality,
        "target_models": target_models if target_models is not None else ["sdxl"],
        "target_groups": target_groups if target_groups is not None else ["sdxl"],
        "recommended_vram_gb": recommended_vram_gb,
        "tags": ["8gb", "low-vram"],
        "author": "lora-studio",
        "overrides": {
            "lora_rank": 16,
            "lora_alpha": 16,
            "steps": steps,
            "learning_rate": 0.0001,
            "batch_size": 1,
            "gradient_accumulation": 1,
            "resolution": [512, 768],
            "optimizer": "adamw8bit",
            "dtype": "bf16",
            "quantize": True,
            "low_vram": True,
            "gradient_checkpointing": True,
            "cache_text_embeddings": True,
            "preview_mode": "post_training",
        },
    }


def _sample_model(model_id: str = "custom-dit-v1") -> dict[str, Any]:
    return {
        "schema_version": 1,
        "id": model_id,
        "name": "Custom DiT v1",
        "hf_repo": "org/custom-dit-v1",
        "arch": "custom_dit",
        "modality": "image",
        "group": "custom_dit",
        "domain": "general",
        "memory_class": "heavy",
        "min_vram_gb": 12,
        "min_ram_gb": 24,
        "default_steps": 1000,
        "default_lr": 0.0001,
        "default_resolution": [512, 1024],
        "description": "Sample declarative model manifest.",
        "toolkit": {
            "noise_scheduler": "flowmatch",
            "sampler": "flowmatch",
            "guidance_scale": 4.0,
            "sample_steps": 20,
        },
    }


def test_default_registry_url_and_legacy_fallback(isolated_env: Path) -> None:
    assert DEFAULT_MODEL_REGISTRY_URL == "https://lora-studio.github.io/registry/index.json"
    assert get_app_settings().model_registry_url == DEFAULT_MODEL_REGISTRY_URL

    with get_conn() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)",
            (
                "model_registry_url",
                "https://lora-studio.github.io/lora-studio-registry/index.json",
                "2026-12-26T00:00:00+00:00",
            ),
        )
        conn.commit()

    assert get_app_settings().model_registry_url == DEFAULT_MODEL_REGISTRY_URL

    update_app_settings(
        AppSettingsUpdate(
            model_registry_url="https://lora-studio.github.io/lora-studio-registry/index.json"
        )
    )
    assert get_app_settings().model_registry_url == DEFAULT_MODEL_REGISTRY_URL


def test_remote_sync_loads_models_and_community_presets(
    isolated_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    payload = {
        "schema_version": 1,
        "source_repo": "lora-studio/registry",
        "models": [_sample_model("test-remote-dit")],
        "presets": [
            _sample_preset("flux-char-16gb", recommended_vram_gb=16),
            _sample_preset("broken-preset", modality="audio"),  # invalid modality -> skipped
            _sample_preset("future-preset", schema_version=99),  # newer schema -> skipped
        ],
    }

    def fake_urlopen(req: object, timeout: float = 10.0) -> _FakeHttpResponse:
        return _FakeHttpResponse(json.dumps(payload).encode("utf-8"), etag='"etag-v1"')

    monkeypatch.setattr(
        "backend.runners.catalog.registry_sync.urllib.request.urlopen", fake_urlopen
    )

    res = sync_remote_catalog()
    assert res.status == "updated"
    assert res.synced_models == 1
    assert res.synced_presets == 1
    assert res.skipped_presets == 2
    assert res.total_presets == 1

    assert "test-remote-dit" in get_base_models()
    presets = get_community_presets()
    assert list(presets.keys()) == ["flux-char-16gb"]
    assert presets["flux-char-16gb"].overrides.steps == 1200

    status = get_catalog_status()
    assert status.remote_count == 1
    assert status.remote_presets_count == 1
    assert status.total_presets_count == 1


def test_custom_preset_pack_import_override_and_delete(isolated_env: Path) -> None:
    remote_dir = isolated_env / "system" / "catalog"
    remote_dir.mkdir(parents=True, exist_ok=True)
    (remote_dir / "remote_index.json").write_text(
        json.dumps(
            {
                "schema_version": 1,
                "models": [],
                "presets": [_sample_preset("shared-preset", name="Remote Name", steps=1000)],
            }
        ),
        encoding="utf-8",
    )
    invalidate_base_models_cache()
    assert get_community_presets()["shared-preset"].name == "Remote Name"

    # Import standalone preset manifest overriding the remote one
    custom_preset = _sample_preset("shared-preset", name="Custom Override", steps=1800)
    imp = import_custom_catalog_pack("my-preset.json", json.dumps(custom_preset))
    assert imp.imported_models == 0
    assert imp.imported_presets == 1
    assert imp.preset_ids == ["shared-preset"]
    assert imp.total_presets == 1
    assert get_community_presets()["shared-preset"].name == "Custom Override"
    assert get_community_presets()["shared-preset"].overrides.steps == 1800

    status = get_catalog_status()
    assert status.custom_presets_count == 1
    assert status.custom_packs[0].preset_ids == ["shared-preset"]
    assert status.custom_packs[0].preset_count == 1

    # Delete reverts to remote preset
    after = delete_custom_catalog_pack("my-preset.json")
    assert after is not None
    assert after.custom_presets_count == 0
    assert get_community_presets()["shared-preset"].name == "Remote Name"


def test_combined_custom_pack_and_presets_endpoint(isolated_env: Path) -> None:
    combined = {
        "schema_version": 1,
        "models": [_sample_model("combo-model")],
        "presets": [_sample_preset("combo-preset", target_models=["combo-model"])],
    }
    client = TestClient(create_app())
    resp = client.post(
        "/api/training/catalog/custom",
        json={"filename": "combo-pack.json", "content": json.dumps(combined)},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["imported_models"] == 1
    assert body["imported_presets"] == 1
    assert body["model_ids"] == ["combo-model"]
    assert body["preset_ids"] == ["combo-preset"]

    presets_resp = client.get("/api/training/presets")
    assert presets_resp.status_code == 200
    data = presets_resp.json()
    assert any(m["id"] == "combo-model" for m in data["models"])
    assert any(p["id"] == "combo-preset" for p in data["community_presets"])
