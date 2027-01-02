from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from backend.process_utils import terminate_process_tree


def test_desktop_stdin_eof_triggers_graceful_lifespan_shutdown(tmp_path: Path) -> None:
    marker_file = tmp_path / "shutdown_ran.marker"
    data_dir = tmp_path / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    child_script = f"""
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI

from backend.app import lifespan

marker = Path({str(marker_file)!r})

@asynccontextmanager
async def wrapped_lifespan(app: FastAPI):
    async with lifespan(app):
        print("READY", flush=True)
        try:
            yield
        finally:
            marker.write_text("shutdown_clean", encoding="utf-8")

app = FastAPI(lifespan=wrapped_lifespan)
uvicorn.run(app, host="127.0.0.1", port=0, log_level="error")
"""

    env = os.environ.copy()
    env["LORA_STUDIO_DATA_DIR"] = str(data_dir)
    env["LORA_STUDIO_DISABLE_AUTO_DISCOVERY"] = "1"
    env["LORA_STUDIO_DISABLE_AUTO_CATALOG_SYNC"] = "1"
    env["LORA_STUDIO_SHUTDOWN_ON_STDIN_EOF"] = "1"

    popen_kwargs: dict[str, object] = {}
    if sys.platform == "win32":
        popen_kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW

    proc = subprocess.Popen(
        [sys.executable, "-c", child_script],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=env,
        **popen_kwargs,
    )
    try:
        assert proc.stdout is not None
        ready_line = proc.stdout.readline().decode("utf-8", errors="replace").strip()
        assert ready_line == "READY", f"Expected READY line, got {ready_line!r}"

        assert proc.stdin is not None
        proc.stdin.close()

        try:
            exit_code = proc.wait(timeout=5.0)
        except subprocess.TimeoutExpired as exc:
            raise AssertionError(
                "Backend did not shut down gracefully within 5s after stdin EOF"
            ) from exc

        assert exit_code == 0, f"Expected clean exit code 0, got {exit_code}"
        assert marker_file.is_file(), "Expected lifespan teardown marker file to be written"
        assert marker_file.read_text(encoding="utf-8") == "shutdown_clean"
    finally:
        if proc.poll() is None:
            terminate_process_tree(proc)
