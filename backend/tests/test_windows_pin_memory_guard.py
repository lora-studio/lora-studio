from __future__ import annotations

import asyncio
import gc
import importlib.util
import io
import os
import subprocess
import sys
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from backend.runners.ai_toolkit.win_pin_guard import (
    _SHIM_DIR,
    PIN_LIMIT_ENV_VAR,
    apply_windows_pin_memory_guard_env,
    compute_windows_pin_budget_mb,
)


def _load_sitecustomize_module() -> Any:
    path = _SHIM_DIR / "sitecustomize.py"
    spec = importlib.util.spec_from_file_location("lora_studio_win_sitecustomize", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_compute_windows_pin_budget_mb() -> None:
    mib = 1024 * 1024
    assert compute_windows_pin_budget_mb(16 * 1024 * mib) == 4096
    assert compute_windows_pin_budget_mb(16150 * mib) == 4037
    assert compute_windows_pin_budget_mb(32 * 1024 * mib) == 11468
    assert compute_windows_pin_budget_mb(8 * 1024 * mib) == 2048
    assert compute_windows_pin_budget_mb(512 * mib) == 512


def test_apply_windows_pin_memory_guard_env() -> None:
    mib = 1024 * 1024
    # Windows CUDA sets budget and prepends _win_shim
    win_env = apply_windows_pin_memory_guard_env(
        {},
        is_amd_rocm=False,
        platform_name="win32",
        total_ram_bytes=16 * 1024 * mib,
    )
    assert win_env[PIN_LIMIT_ENV_VAR] == "4096"
    assert win_env["PYTHONPATH"].split(os.pathsep)[0] == str(_SHIM_DIR)

    # Idempotent prepend
    win_env_again = apply_windows_pin_memory_guard_env(
        dict(win_env),
        is_amd_rocm=False,
        platform_name="win32",
        total_ram_bytes=16 * 1024 * mib,
    )
    assert win_env_again["PYTHONPATH"].split(os.pathsep).count(str(_SHIM_DIR)) == 1

    # Preserves existing PYTHONPATH and custom positive budget
    custom_env = apply_windows_pin_memory_guard_env(
        {"PYTHONPATH": r"C:\custom\pkg", PIN_LIMIT_ENV_VAR: "2048"},
        is_amd_rocm=False,
        platform_name="win32",
    )
    assert custom_env[PIN_LIMIT_ENV_VAR] == "2048"
    assert custom_env["PYTHONPATH"] == f"{_SHIM_DIR}{os.pathsep}C:\\custom\\pkg"

    # Explicit opt-out with 0 or invalid value leaves env untouched
    opt_out = apply_windows_pin_memory_guard_env(
        {PIN_LIMIT_ENV_VAR: "0"},
        is_amd_rocm=False,
        platform_name="win32",
    )
    assert "PYTHONPATH" not in opt_out

    invalid = apply_windows_pin_memory_guard_env(
        {PIN_LIMIT_ENV_VAR: "disabled"},
        is_amd_rocm=False,
        platform_name="win32",
    )
    assert "PYTHONPATH" not in invalid

    # Linux and ROCm are no-ops
    assert apply_windows_pin_memory_guard_env({}, is_amd_rocm=False, platform_name="linux") == {}
    assert apply_windows_pin_memory_guard_env({}, is_amd_rocm=True, platform_name="win32") == {}


def test_install_pin_memory_guard_caps_releases_and_handles_oom() -> None:
    shim = _load_sitecustomize_module()
    calls: list[int] = []
    should_fail = False

    class FakeTensor:
        def __init__(self, nbytes: int, device: str = "cpu", pinned: bool = False) -> None:
            self._nbytes = nbytes
            self.device = SimpleNamespace(type=device)
            self._pinned = pinned

        def is_pinned(self) -> bool:
            return self._pinned

        def numel(self) -> int:
            return self._nbytes

        def element_size(self) -> int:
            return 1

        def pin_memory(self) -> FakeTensor:
            calls.append(self._nbytes)
            if should_fail:
                raise RuntimeError("CUDA error: out of memory")
            return FakeTensor(self._nbytes, device=self.device.type, pinned=True)

    fake_torch = SimpleNamespace(Tensor=FakeTensor)
    state = shim.install_pin_memory_guard(fake_torch, max_pinned_bytes=100)

    # Double-install is idempotent
    state_again = shim.install_pin_memory_guard(fake_torch, max_pinned_bytes=1)
    assert state_again is state

    # Pinning within budget works
    t1 = FakeTensor(60)
    p1 = t1.pin_memory()
    assert p1.is_pinned()
    assert state["pinned_bytes"] == 60
    assert calls == [60]

    # Over-budget skips underlying pin_memory and returns self
    t2 = FakeTensor(50)
    p2 = t2.pin_memory()
    assert p2 is t2
    assert state["skipped"] == 1
    assert calls == [60]

    # Releasing p1 frees budget via weakref.finalize
    del p1
    gc.collect()
    assert state["pinned_bytes"] == 0

    p2_retry = t2.pin_memory()
    assert p2_retry.is_pinned()
    assert state["pinned_bytes"] == 50
    assert calls == [60, 50]

    # Non-CPU and already-pinned tensors pass through untouched
    cuda_t = FakeTensor(999, device="cuda")
    assert cuda_t.pin_memory().is_pinned()
    already_t = FakeTensor(999, device="cpu", pinned=True)
    assert already_t.pin_memory().is_pinned()
    assert calls == [60, 50, 999, 999]

    # RuntimeError sets exhausted=1 and subsequent calls skip without calling orig_pin
    should_fail = True
    t3 = FakeTensor(10)
    assert t3.pin_memory() is t3
    assert state["exhausted"] == 1
    assert state["pinned_bytes"] == 50
    calls_after_oom = len(calls)
    t4 = FakeTensor(10)
    assert t4.pin_memory() is t4
    assert len(calls) == calls_after_oom


def test_sitecustomize_auto_installs_in_subprocess(tmp_path: Path) -> None:
    (tmp_path / "torch.py").write_text(
        "\n".join(
            [
                "from types import SimpleNamespace",
                "class Tensor:",
                "    def __init__(self, nbytes):",
                "        self._nbytes = nbytes",
                "        self.device = SimpleNamespace(type='cpu')",
                "        self._pinned = False",
                "    def is_pinned(self): return self._pinned",
                "    def numel(self): return self._nbytes",
                "    def element_size(self): return 1",
                "    def pin_memory(self):",
                "        out = Tensor(self._nbytes)",
                "        out._pinned = True",
                "        return out",
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    env = os.environ.copy()
    env["PYTHONPATH"] = str(tmp_path)
    env[PIN_LIMIT_ENV_VAR] = "1"
    env = apply_windows_pin_memory_guard_env(env, platform_name="win32")

    proc = subprocess.run(
        [
            sys.executable,
            "-c",
            (
                "import torch; "
                "assert getattr(torch.Tensor.pin_memory, '_lora_studio_pin_guarded', False); "
                "t = torch.Tensor(2 * 1024 * 1024); "
                "assert t.pin_memory() is t; "
                "print('GUARD_OK')"
            ),
        ],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    assert "GUARD_OK" in proc.stdout


def test_run_ai_toolkit_subprocess_applies_windows_pin_guard(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    from backend.runners.ai_toolkit.runner import run_ai_toolkit_subprocess

    captured_env: dict[str, str] = {}

    class DummyProc:
        pid = 12345
        stdout = io.StringIO("")

        def poll(self) -> int:
            return 0

        def wait(self) -> int:
            return 0

    def fake_popen(*args: Any, **kwargs: Any) -> DummyProc:
        captured_env.update(kwargs["env"])
        return DummyProc()

    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setattr(subprocess, "CREATE_NO_WINDOW", 0x08000000, raising=False)
    monkeypatch.setattr(subprocess, "Popen", fake_popen)

    active: Any = SimpleNamespace(
        lock=threading.Lock(),
        cancelled=False,
        is_rocm=False,
        process=None,
        current_step=0,
        peak_vram_mb=None,
        peak_ram_mb=None,
    )
    manager: Any = SimpleNamespace(
        _emit_log=lambda *a, **kw: None,
        _record_metric=lambda *a, **kw: None,
        _set_phase=lambda *a, **kw: None,
        _broadcast=lambda *a, **kw: None,
    )

    loop = asyncio.new_event_loop()
    try:
        rc = run_ai_toolkit_subprocess(
            manager,
            loop,
            "job1",
            active,
            sys.executable,
            None,
            tmp_path / "run.py",
            tmp_path / "config.yaml",
            tmp_path,
            is_rocm=False,
        )
    finally:
        loop.close()

    assert rc == 0
    assert PIN_LIMIT_ENV_VAR in captured_env
    assert str(_SHIM_DIR) in captured_env.get("PYTHONPATH", "").split(os.pathsep)
