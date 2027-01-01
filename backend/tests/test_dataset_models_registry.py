from __future__ import annotations

import json
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.config import get_catalog_dir
from backend.dataset.workers.worker_runs import DatasetWorkerRun
from backend.db import init_db
from backend.runners.catalog.registry import (
    DATASET_MODELS,
    get_dataset_models,
    invalidate_base_models_cache,
)
from backend.runners.catalog.registry_sync import (
    get_catalog_status,
    import_custom_catalog_pack,
)
from backend.runners.hw_reports.dataset_builder import build_dataset_hardware_report_preview
from backend.system.capabilities import build_hardware_capabilities
from backend.system.schemas import CpuInfo, EnvironmentInfo, GpuInfo, MemoryInfo, SystemInfoResponse
from backend.system.storage.model_usage import resolve_worker_hf_repo


def _fake_sys_info() -> SystemInfoResponse:
    return SystemInfoResponse(
        gpus=[
            GpuInfo(
                index=0,
                name="NVIDIA GeForce RTX 4090",
                vendor="nvidia",
                vram_total_mb=24576,
                vram_used_mb=256,
                vram_free_mb=24320,
                compute_capability="8.9",
                supports_bf16=True,
                supports_fp8=True,
                driver_version="566.03",
                cuda_version="12.6",
            )
        ],
        gpu_error=None,
        cpu=CpuInfo(physical_cores=8, logical_cores=16, usage_pct=10.0),
        memory=MemoryInfo(total_mb=65536, used_mb=4096, available_mb=61440, usage_pct=6.2),
        environment=EnvironmentInfo(os_name="Windows", os_version="11", python_version="3.14.0"),
        recommended_vram_tier="24gb_plus",
        timestamp="2027-01-01T00:00:00Z",
    )


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    data_dir = tmp_path / "app_data"
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(data_dir))
    monkeypatch.setenv("LORA_STUDIO_DISABLE_AUTO_CATALOG_SYNC", "1")
    monkeypatch.setenv("LORA_STUDIO_DISABLE_AUTO_DISCOVERY", "1")
    invalidate_base_models_cache()
    init_db()
    yield data_dir
    invalidate_base_models_cache()


def test_dataset_models_3layer_merge_and_offline_pinning(isolated_env: Path) -> None:
    remote_index = get_catalog_dir() / "remote_index.json"
    remote_index.parent.mkdir(parents=True, exist_ok=True)
    remote_index.write_text(
        json.dumps(
            {
                "schema_version": 1,
                "models": [],
                "dataset_models": [
                    {
                        "schema_version": 1,
                        "id": "custom_span_x4",
                        "name": "Remote SPAN 4x",
                        "hf_repo": "org/span-x4",
                        "filename": "span_x4.safetensors",
                        "tasks": ["upscale"],
                        "engines": ["spandrel"],
                        "modality": "image",
                        "group": "span",
                        "min_vram_gb": 4,
                        "description": "Remote upscaler.",
                        "runtime": {"driver": "spandrel", "tile_size": 256, "overlap": 16},
                    }
                ],
            }
        ),
        encoding="utf-8",
    )

    custom_pack = {
        "schema_version": 1,
        "id": "custom_span_x4",
        "name": "Custom SPAN 4x Override",
        "hf_repo": "org/span-x4-v2",
        "filename": "span_x4_v2.safetensors",
        "tasks": ["upscale"],
        "engines": ["spandrel"],
        "modality": "image",
        "group": "span",
        "min_vram_gb": 6,
        "description": "Custom override.",
        "chips": [{"label": "Custom", "tone": "emerald"}],
        "runtime": {"driver": "spandrel", "tile_size": 384, "overlap": 24},
    }
    res = import_custom_catalog_pack("custom_span.json", json.dumps(custom_pack))
    assert res.imported_dataset_models == 1
    assert res.dataset_model_ids == ["custom_span_x4"]

    models = get_dataset_models(force_reload=True)
    assert models["custom_span_x4"].name == "Custom SPAN 4x Override"
    assert models["custom_span_x4"].hf_repo == "org/span-x4-v2"
    assert models["custom_span_x4"].runtime.tile_size == 384

    keys = list(models.keys())
    assert keys[-2:] == ["heuristic", "lanczos"]

    status = get_catalog_status()
    assert status.bundled_dataset_models_count == len(DATASET_MODELS)
    assert status.remote_dataset_models_count == 1
    assert status.custom_dataset_models_count == 1
    assert status.total_dataset_models_count == len(DATASET_MODELS) + 1


def test_dataset_models_rejects_reserved_and_unsafe_entries(isolated_env: Path) -> None:
    custom_dir = get_catalog_dir() / "custom"
    custom_dir.mkdir(parents=True, exist_ok=True)
    (custom_dir / "bad_tools.json").write_text(
        json.dumps(
            {
                "schema_version": 1,
                "dataset_models": [
                    {
                        "id": "heuristic",
                        "name": "Hijack",
                        "hf_repo": "org/repo",
                        "tasks": ["autotag"],
                        "engines": ["transformers"],
                        "description": "bad",
                    },
                    {
                        "id": "lanczos",
                        "name": "Hijack",
                        "hf_repo": "org/repo",
                        "tasks": ["upscale"],
                        "engines": ["spandrel"],
                        "description": "bad",
                    },
                    {
                        "id": "bad_repo",
                        "name": "Bad Repo",
                        "hf_repo": "../evil/repo",
                        "tasks": ["upscale"],
                        "engines": ["spandrel"],
                        "description": "bad",
                    },
                    {
                        "id": "bad_file",
                        "name": "Bad File",
                        "hf_repo": "org/repo",
                        "filename": "../evil.pth",
                        "tasks": ["upscale"],
                        "engines": ["spandrel"],
                        "description": "bad",
                    },
                    {
                        "id": "bad_mlx",
                        "name": "Bad MLX",
                        "hf_repo": "org/repo",
                        "tasks": ["autotag"],
                        "engines": ["transformers", "mlx-vlm"],
                        "description": "bad",
                        "runtime": {"mlx_hf_repo": "evil:repo/name"},
                    },
                    {
                        "id": "bad_offline",
                        "name": "Bad Offline",
                        "hf_repo": "",
                        "tasks": ["autotag"],
                        "engines": [],
                        "offline": True,
                        "description": "bad",
                    },
                ],
            }
        ),
        encoding="utf-8",
    )

    models = get_dataset_models(force_reload=True)
    assert set(models.keys()) == set(DATASET_MODELS.keys())


def test_capabilities_usage_and_hw_reports_use_registry(
    isolated_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pack = {
        "schema_version": 1,
        "dataset_models": [
            {
                "id": "custom_qwen_vl",
                "name": "Custom Qwen VL",
                "hf_repo": "org/custom-qwen-vl",
                "tasks": ["autotag", "video_caption"],
                "engines": ["transformers", "mlx-vlm"],
                "modality": "both",
                "group": "vlm",
                "min_vram_gb": 8,
                "description": "Custom VLM.",
                "runtime": {
                    "driver": "qwen25vl",
                    "mlx_hf_repo": "org/custom-qwen-vl-4bit",
                    "supports_4bit": True,
                    "min_vram_fp16_gb": 18,
                },
            },
            {
                "id": "custom_yolo_obj",
                "name": "Custom YOLO",
                "hf_repo": "org/custom-yolo",
                "filename": "obj/model.onnx",
                "tasks": ["autocrop"],
                "engines": ["onnxruntime"],
                "modality": "image",
                "group": "yolo",
                "min_vram_gb": 0,
                "description": "Custom YOLO detector.",
                "runtime": {"driver": "yolo", "bbox_kind": "person"},
            },
            {
                "id": "custom_upscaler_x4",
                "name": "Custom Upscaler 4x",
                "hf_repo": "org/custom-upscaler",
                "filename": "custom_x4.safetensors",
                "tasks": ["upscale"],
                "engines": ["spandrel"],
                "modality": "image",
                "group": "photo",
                "min_vram_gb": 6,
                "description": "Custom Spandrel upscaler.",
                "runtime": {"driver": "spandrel", "tile_size": 512, "overlap": 32},
            },
        ],
    }
    import_custom_catalog_pack("custom_tools.json", json.dumps(pack))

    caps = build_hardware_capabilities(_fake_sys_info(), hide_unsupported_options=True)
    assert any(m.id == "custom_qwen_vl" for m in caps.dataset.models)
    assert any(c.id == "custom_qwen_vl" for c in caps.dataset.autotag_models)
    assert "custom_qwen_vl" in caps.dataset.autotag_model_quantizations
    assert any(c.id == "custom_yolo_obj" for c in caps.dataset.autocrop_models)
    assert any(c.id == "custom_upscaler_x4" for c in caps.dataset.upscale_models)

    assert resolve_worker_hf_repo("autotag", "custom_qwen_vl") == "org/custom-qwen-vl"
    assert resolve_worker_hf_repo("autocrop", "custom_yolo_obj") == "org/custom-yolo"
    assert resolve_worker_hf_repo("upscale", "custom_upscaler_x4") == "org/custom-upscaler"

    monkeypatch.setattr(
        "backend.runners.hw_reports.dataset_builder.collect_system_info",
        _fake_sys_info,
    )
    run = DatasetWorkerRun(
        id="run123456789",
        dataset_id="ds123456",
        task="upscale",
        model="custom_upscaler_x4",
        status="completed",
        processed=10,
        total=10,
        profile={"scale": 4, "tile_size": 512},
        duration_sec=20,
        created_at="2027-01-01T00:00:00Z",
    )
    preview = build_dataset_hardware_report_preview(run)
    assert preview.eligible is True
    assert preview.payload is not None
    assert preview.payload.engine == "spandrel"
    assert preview.payload.model_id == "custom_upscaler_x4"


def test_worker_routers_reject_unknown_model_with_400(isolated_env: Path) -> None:
    app = create_app()
    with TestClient(app) as client:
        ds = client.post(
            "/api/datasets",
            json={"name": "Test DS", "trigger_word": "tok", "target_resolution": 1024},
        ).json()
        ds_id = ds["id"]

        for endpoint in ("autotag/start", "autocrop/start", "upscale/start"):
            res = client.post(f"/api/datasets/{ds_id}/{endpoint}", json={"model": "no_such_model"})
            assert res.status_code == 400, f"{endpoint} returned {res.status_code}: {res.text}"


def test_workers_dispatch_declaratively_via_manifest_driver(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from backend.workers import (
        autocrop_worker,
        autotag_worker,
        upscale_worker,
        video_caption_worker,
    )

    img_item = {"id": "item1", "source_path": str(tmp_path / "a.png")}
    called: list[tuple[str, str]] = []

    monkeypatch.setattr("importlib.util.find_spec", lambda _name: object())

    def _fake_spandrel(_items: Any, cfg: dict[str, Any], model_key: str) -> None:
        called.append(("spandrel", f"{model_key}:{cfg['hf_model_id']}:{cfg['filename']}"))

    def _fake_yolo(_items: Any, cfg: dict[str, Any], model_key: str) -> None:
        called.append(("yolo", f"{model_key}:{cfg['hf_model_id']}:{cfg['filename']}"))

    def _fake_qwen(_items: Any, cfg: dict[str, Any], default_model_id: str) -> None:
        called.append(("qwen25vl", f"{cfg['hf_model_id']}:{default_model_id}"))

    def _fake_video_qwen(_items: Any, cfg: dict[str, Any], default_model_id: str) -> None:
        called.append(("video_qwen25vl", f"{cfg['hf_model_id']}:{default_model_id}"))

    monkeypatch.setattr(upscale_worker, "_run_spandrel", _fake_spandrel)
    monkeypatch.setattr(autocrop_worker, "_run_yolo", _fake_yolo)
    monkeypatch.setattr(autotag_worker, "_run_qwen25vl", _fake_qwen)
    monkeypatch.setattr(video_caption_worker, "_run_video_qwen25vl", _fake_video_qwen)

    cases = [
        (
            upscale_worker.main,
            {
                "model": "custom_span",
                "driver": "spandrel",
                "hf_model_id": "org/span",
                "filename": "span.safetensors",
                "items": [img_item],
            },
        ),
        (
            autocrop_worker.main,
            {
                "model": "custom_yolo",
                "driver": "yolo",
                "hf_model_id": "org/yolo",
                "filename": "yolo.onnx",
                "items": [img_item],
            },
        ),
        (
            autotag_worker.main,
            {
                "model": "custom_qwen",
                "driver": "qwen25vl",
                "hf_model_id": "org/qwen",
                "quantization": "bf16",
                "items": [img_item],
            },
        ),
        (
            video_caption_worker.main,
            {
                "model": "custom_vqwen",
                "driver": "qwen25vl",
                "hf_model_id": "org/vqwen",
                "quantization": "bf16",
                "items": [img_item],
            },
        ),
    ]

    for idx, (runner_main, payload) in enumerate(cases):
        manifest_path = tmp_path / f"manifest_{idx}.json"
        manifest_path.write_text(json.dumps(payload), encoding="utf-8")
        monkeypatch.setattr(sys, "argv", ["worker", "--manifest", str(manifest_path)])
        assert runner_main() == 0

    capsys.readouterr()
    assert called == [
        ("spandrel", "custom_span:org/span:span.safetensors"),
        ("yolo", "custom_yolo:org/yolo:yolo.onnx"),
        ("qwen25vl", "org/qwen:Qwen/Qwen2.5-VL-7B-Instruct"),
        ("video_qwen25vl", "org/vqwen:Qwen/Qwen2.5-VL-7B-Instruct"),
    ]
