from __future__ import annotations

import asyncio
import subprocess
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.config import get_cache_dir, get_data_dir, get_pip_cache_dir, get_uv_cache_dir
from backend.process_utils import apply_package_cache_env
from backend.runners.engine_installer.manager import TrainingEngineManager
from backend.system.ml_runtime.manager import MlRuntimeManager


class _FakeStdout:
    def __iter__(self):
        return iter(())

    def close(self) -> None:
        return None


class _FakePopen:
    def __init__(self, captured: list[dict[str, str]], env: dict[str, str], **_kwargs: Any) -> None:
        captured.append(dict(env))
        self.stdout = _FakeStdout()

    def poll(self) -> int:
        return 0

    def wait(self, timeout: float | None = None) -> int:
        return 0


def test_package_cache_dirs_live_under_data_dir() -> None:
    data_dir = get_data_dir()
    cache_dir = get_cache_dir()
    uv_dir = get_uv_cache_dir()
    pip_dir = get_pip_cache_dir()

    assert cache_dir == data_dir / "cache"
    assert uv_dir == cache_dir / "uv"
    assert pip_dir == cache_dir / "pip"
    assert cache_dir.is_dir()
    assert uv_dir.is_dir()
    assert pip_dir.is_dir()


def test_apply_package_cache_env_defaults_and_preserves_overrides() -> None:
    default_env = apply_package_cache_env({})
    assert default_env["UV_CACHE_DIR"] == str(get_uv_cache_dir())
    assert default_env["PIP_CACHE_DIR"] == str(get_pip_cache_dir())

    custom_uv = str(get_data_dir() / "custom-uv")
    custom_pip = str(get_data_dir() / "custom-pip")
    override_env = apply_package_cache_env({"UV_CACHE_DIR": custom_uv, "PIP_CACHE_DIR": custom_pip})
    assert override_env["UV_CACHE_DIR"] == custom_uv
    assert override_env["PIP_CACHE_DIR"] == custom_pip


def test_ml_runtime_manager_passes_managed_cache_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("UV_CACHE_DIR", raising=False)
    monkeypatch.delenv("PIP_CACHE_DIR", raising=False)
    captured: list[dict[str, str]] = []

    def fake_popen(_args: list[str], **kwargs: Any) -> _FakePopen:
        return _FakePopen(captured, kwargs["env"])

    monkeypatch.setattr(subprocess, "Popen", fake_popen)

    async def _run() -> None:
        loop = asyncio.get_running_loop()
        manager = MlRuntimeManager()
        manager._run_cmd(loop, ["echo", "ok"], "Testing", 0, 100)

    asyncio.run(_run())
    assert len(captured) == 1
    assert Path(captured[0]["UV_CACHE_DIR"]) == get_uv_cache_dir()
    assert Path(captured[0]["PIP_CACHE_DIR"]) == get_pip_cache_dir()


def test_engine_installer_manager_passes_managed_cache_env(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("UV_CACHE_DIR", raising=False)
    monkeypatch.delenv("PIP_CACHE_DIR", raising=False)
    captured: list[dict[str, str]] = []

    def fake_popen(_args: list[str], **kwargs: Any) -> _FakePopen:
        return _FakePopen(captured, kwargs["env"])

    monkeypatch.setattr(subprocess, "Popen", fake_popen)

    async def _run() -> None:
        loop = asyncio.get_running_loop()
        manager = TrainingEngineManager()
        manager._run_cmd(
            loop,
            ["echo", "ok"],
            stage="preparing",
            step_msg="Testing",
            start_pct=0,
            end_pct=100,
        )

    asyncio.run(_run())
    assert len(captured) == 1
    assert Path(captured[0]["UV_CACHE_DIR"]) == get_uv_cache_dir()
    assert Path(captured[0]["PIP_CACHE_DIR"]) == get_pip_cache_dir()


def test_model_storage_includes_disk_usage(api_client: TestClient) -> None:
    resp = api_client.get("/api/system/models/storage")
    assert resp.status_code == 200
    data = resp.json()
    disk = data["disk_usage"]
    assert disk is not None
    assert disk["total_bytes"] > 0
    assert disk["free_bytes"] >= 0
    assert 0.0 <= disk["percent_used"] <= 100.0
    assert isinstance(disk["low_space"], bool)


def test_probe_disk_usage_existing_and_missing_child(
    api_client: TestClient, tmp_path: Path
) -> None:
    existing_dir = tmp_path / "models_root"
    existing_dir.mkdir()

    resp_existing = api_client.post(
        "/api/system/storage/probe-disk", json={"path": str(existing_dir)}
    )
    assert resp_existing.status_code == 200
    info = resp_existing.json()
    assert info["probe_path"] == str(existing_dir.resolve())
    assert info["total_bytes"] > 0
    assert info["free_bytes"] >= 0
    assert 0.0 <= info["percent_used"] <= 100.0

    missing_child = existing_dir / "nested" / "hf_cache"
    resp_child = api_client.post(
        "/api/system/storage/probe-disk", json={"path": str(missing_child)}
    )
    assert resp_child.status_code == 200
    child_info = resp_child.json()
    assert child_info["path"] == str(missing_child.resolve())
    assert child_info["probe_path"] == str(existing_dir.resolve())
    assert child_info["total_bytes"] > 0


@pytest.mark.parametrize("bad_path", ["", "   ", "../escape", "\x00bad"])
def test_probe_disk_usage_rejects_invalid_paths(api_client: TestClient, bad_path: str) -> None:
    resp = api_client.post("/api/system/storage/probe-disk", json={"path": bad_path})
    assert resp.status_code == 422
