from __future__ import annotations

import io
import json
import urllib.error
import urllib.request
from collections.abc import Iterator
from email.message import Message
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.db import get_conn
from backend.runners.hardware_monitor import PeakMemoryTracker
from backend.runners.hw_reports import (
    MAX_REPORT_BYTES,
    REMOTE_HW_SNAPSHOT_FILENAME,
    HardwareReportV1,
    build_hardware_report_preview,
    compute_dedupe_key,
    maybe_auto_submit_hardware_report,
    submit_hardware_report,
)
from backend.runners.schemas import (
    TrainingConfig,
    TrainingEngineHealth,
    TrainingJob,
)
from backend.system.schemas import (
    AppSettingsUpdate,
    CpuInfo,
    EnvironmentInfo,
    GpuInfo,
    MemoryInfo,
    SystemInfoResponse,
)
from backend.system.settings import get_app_settings, update_app_settings


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(tmp_path / "app_data"))
    monkeypatch.setenv("LORA_STUDIO_DISABLE_AUTO_DISCOVERY", "1")
    app = create_app()
    with TestClient(app) as tc:
        yield tc


def _fake_nvidia_sys_info() -> SystemInfoResponse:
    return SystemInfoResponse(
        gpus=[
            GpuInfo(
                index=0,
                vendor="nvidia",
                name="NVIDIA GeForce RTX 4070 Laptop GPU",
                vram_total_mb=8188,
                vram_used_mb=6200,
                vram_free_mb=1988,
                compute_capability="8.9",
                supports_bf16=True,
                supports_fp8=True,
                driver_version="566.14",
                cuda_version="12.6",
            )
        ],
        gpu_error=None,
        cpu=CpuInfo(physical_cores=8, logical_cores=16, usage_pct=15.0),
        memory=MemoryInfo(total_mb=32768, used_mb=12000, available_mb=20768, usage_pct=36.6),
        environment=EnvironmentInfo(
            os_name="Windows",
            os_version="11",
            python_version="3.12.7",
            torch_installed=True,
            torch_version="2.5.1+cu124",
            torch_cuda_available=True,
        ),
        recommended_vram_tier="8gb",
        timestamp="2026-12-27T12:00:00+00:00",
    )


def _fake_apple_sys_info() -> SystemInfoResponse:
    return SystemInfoResponse(
        gpus=[
            GpuInfo(
                index=0,
                vendor="apple",
                name="Apple M3 Max",
                vram_total_mb=36864,
                vram_used_mb=18000,
                vram_free_mb=18864,
                supports_bf16=True,
                supports_fp8=False,
                architecture="arm64",
            )
        ],
        gpu_error=None,
        cpu=CpuInfo(physical_cores=14, logical_cores=14, usage_pct=10.0),
        memory=MemoryInfo(total_mb=36864, used_mb=10000, available_mb=26864, usage_pct=27.0),
        environment=EnvironmentInfo(
            os_name="Darwin",
            os_version="15.2",
            python_version="3.12.4",
            torch_installed=True,
            torch_version="2.5.0",
            torch_mps_available=True,
        ),
        recommended_vram_tier="24gb_plus",
        timestamp="2026-12-27T12:00:00+00:00",
    )


def _insert_job(
    *,
    job_id: str = "job123456789",
    status: str = "completed",
    engine: str = "ai-toolkit",
    base_model: str = "sdxl",
    current_step: int = 500,
    total_steps: int = 500,
    dry_run: bool = False,
    error_message: str | None = None,
    peak_vram_mb: int | None = 7420,
    peak_ram_mb: int | None = 11200,
    steps_per_sec: float | None = 1.25,
    preset_id: str | None = "sdxl-anime-12gb",
    work_dir: str = "/Users/alice/secret/jobs/job123456789",
    trigger_word: str = "secret_person_trigger",
    video_num_frames: int = 49,
    video_fps: int = 16,
    started_at: str = "2026-12-27T10:00:00+00:00",
    finished_at: str = "2026-12-27T10:06:40+00:00",
) -> TrainingJob:
    cfg = TrainingConfig(
        dataset_id="secret_dataset_name",
        name="my_private_portrait_job",
        base_model=base_model,
        trigger_word=trigger_word,
        sample_prompts=["secret prompt of alice at home"],
        steps=total_steps,
        dry_run=dry_run,
        preset_id=preset_id,
        video_num_frames=video_num_frames,
        video_fps=video_fps,
    )
    with get_conn() as conn:
        conn.execute(
            """
            INSERT OR IGNORE INTO datasets (id, name, created_at, updated_at)
            VALUES (?, ?, ?, ?)
            """,
            ("secret_dataset_name", "Alice Private Dataset", started_at, started_at),
        )
        conn.execute(
            """
            INSERT INTO training_jobs (
                id, dataset_id, name, engine, base_model, status, config_json,
                yaml_config, work_dir, current_step, total_steps, steps_per_sec,
                error_message, peak_vram_mb, peak_ram_mb, created_at, started_at, finished_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                job_id,
                "secret_dataset_name",
                "my_private_portrait_job",
                engine,
                base_model,
                status,
                cfg.model_dump_json(),
                "",
                work_dir,
                current_step,
                total_steps,
                steps_per_sec,
                error_message,
                peak_vram_mb,
                peak_ram_mb,
                started_at,
                started_at,
                finished_at,
            ),
        )
    from backend.runners.jobs import training_manager

    job = training_manager.get_job(job_id)
    assert job is not None
    return job


class _FakeHttpResponse:
    def __init__(self, status: int, body: dict[str, Any]) -> None:
        self.status = status
        self._raw = json.dumps(body).encode("utf-8")

    def read(self) -> bytes:
        return self._raw

    def getcode(self) -> int:
        return self.status

    def __enter__(self) -> _FakeHttpResponse:
        return self

    def __exit__(self, _exc_type: object, _exc: object, _tb: object) -> None:
        return None


def test_settings_defaults_and_url_validation(client: TestClient) -> None:
    res = client.get("/api/system/settings")
    assert res.status_code == 200
    data = res.json()
    assert data["hardware_reports_enabled"] is False
    assert data["hardware_reports_api_url"] == "https://api.lora-studio.rodio.sh"

    # Reject insecure non-localhost HTTP
    bad = client.patch(
        "/api/system/settings",
        json={"hardware_reports_api_url": "http://example.com"},
    )
    assert bad.status_code == 422

    # Allow localhost HTTP for dev/tests
    ok_local = client.patch(
        "/api/system/settings",
        json={
            "hardware_reports_enabled": True,
            "hardware_reports_api_url": "http://localhost:8787/",
        },
    )
    assert ok_local.status_code == 200
    assert ok_local.json()["hardware_reports_enabled"] is True
    assert ok_local.json()["hardware_reports_api_url"] == "http://localhost:8787"

    # Reset back to default
    reset = client.patch(
        "/api/system/settings",
        json={"hardware_reports_api_url": "https://api.lora-studio.rodio.sh/"},
    )
    assert reset.status_code == 200
    assert reset.json()["hardware_reports_api_url"] == "https://api.lora-studio.rodio.sh"


def test_build_report_schema_and_no_pii(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "backend.runners.hw_reports.builder.collect_system_info", _fake_nvidia_sys_info
    )
    monkeypatch.setattr(
        "backend.runners.hw_reports.builder.inspect_ai_toolkit_engine",
        lambda _p=None: TrainingEngineHealth(
            engine="ai-toolkit",
            installed=True,
            ready=True,
            git_commit="abc12345",
            torch_version="2.5.1+cu124",
        ),
    )
    monkeypatch.setenv("LORA_STUDIO_RUN_MODE", "desktop")

    job = _insert_job()
    preview = build_hardware_report_preview(job)
    assert preview.eligible is True
    assert preview.payload is not None

    # Validate strict contract mirror
    raw = json.dumps(preview.payload.model_dump(mode="json"))
    assert len(raw.encode("utf-8")) <= MAX_REPORT_BYTES
    HardwareReportV1.model_validate_json(raw)

    assert preview.payload.schema_version == 1
    assert preview.payload.run_mode == "desktop"
    assert preview.payload.model_id == "sdxl"
    assert preview.payload.modality == "image"
    assert preview.payload.preset_id == "sdxl-anime-12gb"
    assert preview.payload.engine == "ai-toolkit"
    assert preview.payload.engine_version == "abc12345"
    assert preview.payload.hardware.gpu_vendor == "nvidia"
    assert preview.payload.hardware.gpu_arch == "ada"
    assert preview.payload.hardware.vram_total_mb == 8188
    assert preview.payload.system.accel_backend == "cuda"
    assert preview.payload.system.python_minor == "3.12"
    assert preview.payload.profile.video_num_frames is None
    assert preview.payload.profile.video_fps is None
    assert preview.payload.result.outcome == "completed"
    assert preview.payload.result.failure_code is None
    assert preview.payload.result.peak_vram_mb == 7420
    assert preview.payload.result.peak_ram_mb == 11200
    assert preview.payload.result.duration_sec == 400
    assert preview.payload.result.avg_steps_per_sec == 1.25

    # Guarantee zero PII leakage
    lower = raw.lower()
    for forbidden in (
        "alice",
        "secret_dataset_name",
        "my_private_portrait_job",
        "secret_person_trigger",
        "secret prompt",
        "hf_",
    ):
        assert forbidden not in lower


def test_build_report_video_and_apple_mflux(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "backend.runners.hw_reports.builder.collect_system_info", _fake_apple_sys_info
    )
    monkeypatch.setattr(
        "backend.runners.hw_reports.builder.inspect_mflux_engine",
        lambda _p=None: TrainingEngineHealth(
            engine="mflux",
            installed=True,
            ready=True,
            mflux_version="0.6.1",
        ),
    )

    mflux_job = _insert_job(job_id="mflux001", engine="mflux", base_model="flux-dev")
    mflux_preview = build_hardware_report_preview(mflux_job)
    assert mflux_preview.eligible is True
    assert mflux_preview.payload is not None
    assert mflux_preview.payload.engine == "mflux"
    assert mflux_preview.payload.engine_version == "0.6.1"
    assert mflux_preview.payload.system.accel_backend == "mlx"
    assert mflux_preview.payload.system.os_family == "macos"

    video_job = _insert_job(
        job_id="video001",
        engine="ai-toolkit",
        base_model="wan21-1.3b",
        video_num_frames=49,
        video_fps=16,
    )
    video_preview = build_hardware_report_preview(video_job)
    assert video_preview.eligible is True
    assert video_preview.payload is not None
    assert video_preview.payload.modality == "video"
    assert video_preview.payload.profile.video_num_frames == 49
    assert video_preview.payload.profile.video_fps == 16


def test_remote_job_uses_snapshot_and_remote_dedupe_key(client: TestClient, tmp_path: Path) -> None:
    work_dir = tmp_path / "remote_job_dir"
    work_dir.mkdir(parents=True)
    missing_job = _insert_job(
        job_id="rem_missing",
        engine="remote",
        work_dir=str(work_dir / "empty"),
    )
    missing_preview = build_hardware_report_preview(missing_job)
    assert missing_preview.eligible is False
    assert missing_preview.ineligible_reason is not None

    snapshot = {
        "remote_job_id": "remote-xyz-999",
        "remote_version": "1.9.1",
        "remote_engine": "ai-toolkit",
        "cpu_arch": "x86_64",
        "system_info": {
            "gpus": [
                {
                    "vendor": "nvidia",
                    "name": "NVIDIA H100 80GB HBM3",
                    "vram_total_mb": 81559,
                    "compute_capability": "9.0",
                    "supports_bf16": True,
                    "supports_fp8": True,
                    "cuda_version": "12.8",
                    "driver_version": "570.86",
                }
            ],
            "memory": {"total_mb": 131072},
            "environment": {
                "os_name": "Linux",
                "os_version": "6.8.0",
                "python_version": "3.12.2",
                "torch_version": "2.6.0+cu128",
            },
        },
        "engine_health": {"git_commit": "deadbeef", "torch_version": "2.6.0+cu128"},
    }
    (work_dir / REMOTE_HW_SNAPSHOT_FILENAME).write_text(json.dumps(snapshot), encoding="utf-8")

    remote_job = _insert_job(
        job_id="rem_ok",
        engine="remote",
        work_dir=str(work_dir),
        current_step=250,
        total_steps=250,
    )
    preview = build_hardware_report_preview(remote_job)
    assert preview.eligible is True
    assert preview.payload is not None
    assert preview.payload.run_mode == "remote"
    assert preview.payload.app_version == "1.9.1"
    assert preview.payload.hardware.gpu_name_raw == "NVIDIA H100 80GB HBM3"
    assert preview.payload.hardware.gpu_arch == "hopper"
    assert preview.payload.system.os_family == "linux"
    assert preview.payload.dedupe_key == compute_dedupe_key("remote-xyz-999", "completed", 250)


@pytest.mark.parametrize(
    ("overrides", "expected_eligible", "expected_failure_code"),
    [
        ({"dry_run": True}, False, None),
        ({"base_model": "custom"}, False, None),
        ({"status": "running", "current_step": 50}, False, None),
        ({"status": "stopped", "current_step": 10, "total_steps": 500}, False, None),
        ({"status": "stopped", "current_step": 25, "total_steps": 500}, True, None),
        ({"status": "completed", "current_step": 10, "total_steps": 500}, False, None),
        (
            {
                "status": "failed",
                "current_step": 5,
                "error_message": "CUDA out of memory. Tried to allocate 2.00 GiB",
            },
            True,
            "cuda_oom",
        ),
        (
            {
                "status": "failed",
                "current_step": 0,
                "error_message": "GatedRepoError: 401 Unauthorized accessing gated repo",
            },
            False,
            None,
        ),
        (
            {
                "status": "failed",
                "current_step": 0,
                "error_message": "ConnectionError: failed downloading weights",
            },
            False,
            None,
        ),
        (
            {
                "status": "failed",
                "current_step": 0,
                "error_message": "No space left on device",
            },
            False,
            None,
        ),
        (
            {
                "status": "failed",
                "current_step": 3,
                "error_message": "RuntimeError: unexpected kernel crash",
            },
            True,
            "unknown",
        ),
    ],
)
def test_eligibility_rules(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    overrides: dict[str, Any],
    expected_eligible: bool,
    expected_failure_code: str | None,
) -> None:
    monkeypatch.setattr(
        "backend.runners.hw_reports.builder.collect_system_info", _fake_nvidia_sys_info
    )
    job = _insert_job(job_id=f"elig_{abs(hash(str(overrides))) % 1_000_000}", **overrides)
    preview = build_hardware_report_preview(job)
    assert preview.eligible is expected_eligible
    if expected_eligible:
        assert preview.payload is not None
        assert preview.payload.result.failure_code == expected_failure_code
    else:
        assert preview.ineligible_reason


def test_submit_routes_and_auto_submit_opt_in(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "backend.runners.hw_reports.builder.collect_system_info", _fake_nvidia_sys_info
    )
    monkeypatch.setenv("LORA_STUDIO_MAINTAINER_TOKEN", "maint-secret-123")
    job = _insert_job(job_id="sub_job_1")

    captured: list[urllib.request.Request] = []

    def _fake_urlopen(req: urllib.request.Request, timeout: float = 10.0) -> _FakeHttpResponse:
        assert timeout == 10.0
        captured.append(req)
        if len(captured) == 1:
            return _FakeHttpResponse(
                201,
                {
                    "status": "accepted",
                    "id": "rep-uuid-1",
                    "verified": True,
                    "gpu_slug": "nvidia-rtx-4070-laptop-8gb",
                    "vram_tier": "8gb",
                },
            )
        return _FakeHttpResponse(200, {"status": "duplicate"})

    monkeypatch.setattr(urllib.request, "urlopen", _fake_urlopen)

    # Auto-submit is strictly opt-in (OFF by default)
    assert get_app_settings().hardware_reports_enabled is False
    maybe_auto_submit_hardware_report(job.id)
    assert len(captured) == 0

    # Preview via HTTP route
    prev_res = client.get(f"/api/training/jobs/{job.id}/hardware-report")
    assert prev_res.status_code == 200
    assert prev_res.json()["eligible"] is True
    assert prev_res.json()["already_submitted"] is False

    # Manual submit via HTTP route
    sub_res = client.post(f"/api/training/jobs/{job.id}/hardware-report")
    assert sub_res.status_code == 200
    body = sub_res.json()
    assert body["status"] == "accepted"
    assert body["report_id"] == "rep-uuid-1"
    assert body["verified"] is True
    assert captured[0].full_url == "https://api.lora-studio.rodio.sh/api/v1/reports"
    assert captured[0].get_header("X-maintainer-token") == "maint-secret-123"

    # Auto-submit enabled skips already-submitted dedupe_key
    update_app_settings(AppSettingsUpdate(hardware_reports_enabled=True))
    maybe_auto_submit_hardware_report(job.id)
    assert len(captured) == 1

    # Explicit second manual submit handles 200 duplicate
    dup = submit_hardware_report(job.id)
    assert dup.status == "duplicate"
    assert len(captured) == 2

    # 404 for unknown job
    assert client.get("/api/training/jobs/does-not-exist/hardware-report").status_code == 404
    assert client.post("/api/training/jobs/does-not-exist/hardware-report").status_code == 404


def test_submit_handles_http_and_network_errors(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "backend.runners.hw_reports.builder.collect_system_info", _fake_nvidia_sys_info
    )
    job = _insert_job(job_id="err_job_1")

    def _http_err(req: urllib.request.Request, timeout: float = 10.0) -> _FakeHttpResponse:
        raise urllib.error.HTTPError(
            req.full_url,
            429,
            "Too Many Requests",
            hdrs=Message(),
            fp=io.BytesIO(json.dumps({"error": "Rate limit exceeded."}).encode("utf-8")),
        )

    monkeypatch.setattr(urllib.request, "urlopen", _http_err)
    res_429 = submit_hardware_report(job.id)
    assert res_429.status == "error"
    assert res_429.http_status == 429
    assert "Rate limit" in res_429.message

    def _net_err(req: urllib.request.Request, timeout: float = 10.0) -> _FakeHttpResponse:
        raise urllib.error.URLError("offline")

    monkeypatch.setattr(urllib.request, "urlopen", _net_err)
    res_net = submit_hardware_report(job.id)
    assert res_net.status == "error"
    assert res_net.http_status is None


def test_peak_memory_tracker_records_and_survives_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    readings = iter([4100, 7350, 5200])

    def _fake_collect() -> tuple[list[GpuInfo], str | None]:
        val = next(readings, 5000)
        return (
            [
                GpuInfo(
                    index=0,
                    vendor="nvidia",
                    name="RTX 4090",
                    vram_total_mb=24576,
                    vram_used_mb=val,
                    vram_free_mb=24576 - val,
                )
            ],
            None,
        )

    monkeypatch.setattr("backend.runners.hardware_monitor._collect_gpus", _fake_collect)
    monkeypatch.setattr(
        "backend.runners.hardware_monitor._sample_process_tree_ram_mb",
        lambda pid: 8192 if pid else None,
    )

    tracker = PeakMemoryTracker(interval_sec=0.05, pid_getter=lambda: 12345)
    tracker.start()
    tracker.sample_once()
    peak_vram, peak_ram = tracker.stop()
    assert peak_vram == 7350
    assert peak_ram == 8192

    def _boom() -> tuple[list[GpuInfo], str | None]:
        raise RuntimeError("nvml failed")

    monkeypatch.setattr("backend.runners.hardware_monitor._collect_gpus", _boom)
    safe_tracker = PeakMemoryTracker(interval_sec=0.05)
    safe_tracker.start()
    vram_none, ram_none = safe_tracker.stop()
    assert vram_none is None
    assert ram_none is None


def test_wsl2_and_windows_rocm_training_reports(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.system.schemas import CpuInfo, EnvironmentInfo, MemoryInfo, SystemInfoResponse

    def _wsl2_amd_sys() -> SystemInfoResponse:
        return SystemInfoResponse(
            gpus=[
                GpuInfo(
                    index=0,
                    vendor="amd",
                    name="AMD Radeon RX 7900 XTX",
                    vram_total_mb=24576,
                    vram_used_mb=1200,
                    vram_free_mb=23376,
                    architecture="gfx1100",
                    rocm_version="6.3",
                    supports_bf16=True,
                )
            ],
            cpu=CpuInfo(physical_cores=8, logical_cores=16, usage_pct=10.0),
            memory=MemoryInfo(total_mb=32768, used_mb=8000, available_mb=24768, usage_pct=24.4),
            environment=EnvironmentInfo(
                os_name="Linux",
                os_version="5.15.167.4-microsoft-standard-WSL2",
                python_version="3.12.7",
                is_wsl=True,
                torch_installed=True,
                torch_version="2.6.0+rocm6.3",
                torch_rocm_available=True,
            ),
            recommended_vram_tier="24gb_plus",
            timestamp="2026-12-28T19:00:00+00:00",
        )

    monkeypatch.setattr("backend.runners.hw_reports.builder.collect_system_info", _wsl2_amd_sys)
    monkeypatch.setattr(
        "backend.system.diagnostics.formatting.detect_issue_os_label",
        lambda: "Linux (WSL2)",
    )
    job = _insert_job(job_id="wsl2_rocm_job")
    preview = build_hardware_report_preview(job)
    assert preview.eligible is True
    assert preview.payload is not None
    assert preview.payload.system.os_family == "wsl2"
    assert preview.payload.system.os_label == "Linux (WSL2)"
    assert preview.payload.system.accel_backend == "rocm"

    def _win_amd_sys() -> SystemInfoResponse:
        return SystemInfoResponse(
            gpus=[
                GpuInfo(
                    index=0,
                    vendor="amd",
                    name="AMD Radeon RX 7900 XTX",
                    vram_total_mb=24576,
                    vram_used_mb=0,
                    vram_free_mb=24576,
                    architecture="gfx1100",
                    rocm_version="6.2",
                    supports_bf16=True,
                )
            ],
            cpu=CpuInfo(physical_cores=8, logical_cores=16, usage_pct=10.0),
            memory=MemoryInfo(total_mb=32768, used_mb=8000, available_mb=24768, usage_pct=24.4),
            environment=EnvironmentInfo(
                os_name="Windows",
                os_version="11",
                python_version="3.12.7",
                is_wsl=False,
                torch_installed=True,
                torch_version="2.5.1+rocm6.2",
                torch_rocm_available=True,
            ),
            recommended_vram_tier="24gb_plus",
            timestamp="2026-12-28T19:00:00+00:00",
        )

    monkeypatch.setattr("backend.runners.hw_reports.builder.collect_system_info", _win_amd_sys)
    win_preview = build_hardware_report_preview(job)
    assert win_preview.eligible is False
    assert win_preview.ineligible_reason is not None
    assert "WSL2" in win_preview.ineligible_reason


def test_dataset_hardware_report_preview_eligibility_and_submit(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.dataset.workers.worker_diagnosis import diagnose_dataset_worker_failure
    from backend.dataset.workers.worker_runs import (
        create_dataset_worker_run,
        finish_dataset_worker_run,
    )
    from backend.runners.hw_reports import submit_dataset_hardware_report
    from backend.system.schemas import CpuInfo, EnvironmentInfo, MemoryInfo, SystemInfoResponse

    def _wsl2_amd_sys() -> SystemInfoResponse:
        return SystemInfoResponse(
            gpus=[
                GpuInfo(
                    index=0,
                    vendor="amd",
                    name="AMD Radeon RX 7900 XTX",
                    vram_total_mb=24576,
                    vram_used_mb=1200,
                    vram_free_mb=23376,
                    architecture="gfx1100",
                    rocm_version="6.3",
                    supports_bf16=True,
                )
            ],
            cpu=CpuInfo(physical_cores=8, logical_cores=16, usage_pct=10.0),
            memory=MemoryInfo(total_mb=32768, used_mb=8000, available_mb=24768, usage_pct=24.4),
            environment=EnvironmentInfo(
                os_name="Linux",
                os_version="5.15.167.4-microsoft-standard-WSL2",
                python_version="3.12.7",
                is_wsl=True,
                torch_installed=True,
                torch_version="2.6.0+rocm6.3",
                torch_rocm_available=True,
            ),
            recommended_vram_tier="24gb_plus",
            timestamp="2026-12-28T19:00:00+00:00",
        )

    monkeypatch.setattr(
        "backend.runners.hw_reports.dataset_builder.collect_system_info", _wsl2_amd_sys
    )
    monkeypatch.setattr(
        "backend.system.diagnostics.formatting.detect_issue_os_label",
        lambda: "Linux (WSL2)",
    )

    # 1. Completed autotag Qwen2.5-VL run
    create_dataset_worker_run(
        run_id="ds_vlm_1",
        dataset_id="ds1",
        task="autotag",
        model="qwen25vl",
        total=10,
        profile={"quantization": "4bit", "prompt_style": "detailed"},
    )
    finish_dataset_worker_run(
        run_id="ds_vlm_1",
        status="completed",
        processed=10,
        total=10,
        peak_vram_mb=9100,
        peak_ram_mb=4200,
        duration_sec=20,
    )
    prev_res = client.get("/api/datasets/worker-runs/ds_vlm_1/hardware-report")
    assert prev_res.status_code == 200
    prev_body = prev_res.json()
    assert prev_body["eligible"] is True
    assert prev_body["payload"]["task"] == "autotag"
    assert prev_body["payload"]["model_id"] == "qwen25vl"
    assert prev_body["payload"]["engine"] == "transformers"
    assert prev_body["payload"]["system"]["os_family"] == "wsl2"
    assert prev_body["payload"]["system"]["accel_backend"] == "rocm"
    assert prev_body["payload"]["result"]["items_processed"] == 10
    assert prev_body["payload"]["result"]["avg_items_per_sec"] == 0.5

    # 2. Offline heuristic model excluded
    create_dataset_worker_run(
        run_id="ds_heur_1",
        dataset_id="ds1",
        task="autotag",
        model="heuristic",
        total=5,
    )
    finish_dataset_worker_run(run_id="ds_heur_1", status="completed", processed=5, total=5)
    assert (
        client.get("/api/datasets/worker-runs/ds_heur_1/hardware-report").json()["eligible"]
        is False
    )

    # 3. Non-hardware failure excluded; OOM failure included
    create_dataset_worker_run(
        run_id="ds_oom_1",
        dataset_id="ds1",
        task="upscale",
        model="realesrgan_x2",
        total=8,
        profile={"scale": 2, "tile_size": 512},
    )
    oom_diag = diagnose_dataset_worker_failure(
        "upscale", "realesrgan_x2", "HIP out of memory", ["RuntimeError: HIP out of memory"]
    )
    assert oom_diag is not None and oom_diag.code == "cuda_oom"
    finish_dataset_worker_run(
        run_id="ds_oom_1",
        status="failed",
        processed=1,
        total=8,
        error_message="HIP out of memory",
        diagnosis=oom_diag,
        stderr_lines=["RuntimeError: HIP out of memory"],
    )
    oom_prev = client.get("/api/datasets/worker-runs/ds_oom_1/hardware-report").json()
    assert oom_prev["eligible"] is True
    assert oom_prev["payload"]["engine"] == "spandrel"
    assert oom_prev["payload"]["result"]["failure_code"] == "cuda_oom"

    # 4. Submit hits /api/v1/dataset/reports
    captured: list[urllib.request.Request] = []

    def _fake_urlopen(req: urllib.request.Request, timeout: float = 10.0) -> _FakeHttpResponse:
        captured.append(req)
        return _FakeHttpResponse(
            201,
            {
                "status": "accepted",
                "id": "ds-rep-1",
                "verified": False,
                "gpu_slug": "amd-rx-7900-xtx-24gb",
                "vram_tier": "24gb",
            },
        )

    monkeypatch.setattr(urllib.request, "urlopen", _fake_urlopen)
    sub_res = submit_dataset_hardware_report("ds_vlm_1")
    assert sub_res.status == "accepted"
    assert sub_res.report_id == "ds-rep-1"
    assert captured[0].full_url == "https://api.lora-studio.rodio.sh/api/v1/dataset/reports"

    # 5. 404 on unknown run
    assert client.get("/api/datasets/worker-runs/missing/hardware-report").status_code == 404
    assert client.post("/api/datasets/worker-runs/missing/hardware-report").status_code == 404


@pytest.mark.parametrize(
    ("compute_capability", "expected_arch"),
    [
        ("5.2", "maxwell"),
        ("6.1", "pascal"),
        ("7.0", "volta"),
        ("7.5", "turing"),
        ("8.0", "ampere"),
        ("8.6", "ampere"),
        ("8.9", "ada"),
        ("9.0", "hopper"),
        ("10.0", "blackwell"),
        ("12.0", "blackwell"),
        ("12.1", "blackwell"),
        (None, None),
        ("bad", None),
    ],
)
def test_infer_nvidia_architecture(
    compute_capability: str | None,
    expected_arch: str | None,
) -> None:
    from backend.system.gpu.nvidia import infer_nvidia_architecture

    assert infer_nvidia_architecture(compute_capability) == expected_arch
