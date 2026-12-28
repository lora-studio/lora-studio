from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from backend.installer_base import InstallStatusLiteral, SubprocessInstallerManager
from backend.runners.engine_installer.steps import (
    _EngineInstallCancelledError,
    run_engine_install_steps,
)
from backend.runners.schemas import TrainingEngineInstallStatus
from backend.system.schemas import GpuVendor


class TrainingEngineManager(SubprocessInstallerManager[TrainingEngineInstallStatus]):
    """Clones and provisions ostris/ai-toolkit inside its own isolated uv Python 3.12 venv."""

    status_cls = TrainingEngineInstallStatus
    cancel_exception_cls = _EngineInstallCancelledError
    default_cancel_reason = "Training engine installation cancelled."
    default_stop_reason = "Training engine installation cancelled by user."
    max_logs = 400
    snapshot_log_limit = 120
    tail_lines_limit = 6
    extra_env = {"GIT_TERMINAL_PROMPT": "0"}

    def _update_status(
        self,
        loop: asyncio.AbstractEventLoop,
        *,
        status: InstallStatusLiteral | None = None,
        stage: str | None = None,
        progress: int | None = None,
        message: str | None = None,
        error: str | None = None,
    ) -> dict[str, Any]:
        def _set_stage(st: TrainingEngineInstallStatus) -> None:
            if stage is not None:
                st.stage = stage

        return self._apply_status_update(
            loop,
            status=status,
            progress=progress,
            message=message,
            error=error,
            mutate=_set_stage if stage is not None else None,
        )

    def _on_stop_status(self, status: TrainingEngineInstallStatus, reason: str) -> None:
        super()._on_stop_status(status, reason)
        status.stage = "cancelled"

    async def start_install(
        self,
        *,
        gpu_vendor: GpuVendor | None = None,
        cuda_version: str | None = None,
        compute_capability: str | None = None,
        rocm_version: str | None = None,
        gpu_architecture: str | None = None,
        update: bool = False,
    ) -> TrainingEngineInstallStatus:
        effective_vendor: GpuVendor = gpu_vendor if gpu_vendor is not None else "nvidia"
        loop = asyncio.get_running_loop()
        return self._start_install_thread(
            loop=loop,
            initial_status=TrainingEngineInstallStatus(
                status="installing",
                stage="preparing",
                progress=3,
                message="Preparing isolated ostris/ai-toolkit environment...",
                error=None,
            ),
            thread_name="training-engine-installer",
            target=self._run_install_thread,
            args=(
                loop,
                effective_vendor,
                cuda_version,
                compute_capability,
                rocm_version,
                gpu_architecture,
                update,
            ),
        )

    def _run_cmd(
        self,
        loop: asyncio.AbstractEventLoop,
        args: list[str],
        *,
        stage: str,
        step_msg: str,
        start_pct: int,
        end_pct: int,
        cwd: Path | None = None,
    ) -> None:
        def _set_stage(st: TrainingEngineInstallStatus) -> None:
            st.stage = stage

        self._run_subprocess(
            loop,
            args,
            step_msg=step_msg,
            start_pct=start_pct,
            end_pct=end_pct,
            cwd=cwd,
            mutate_start=_set_stage,
        )

    def _run_install_thread(
        self,
        loop: asyncio.AbstractEventLoop,
        gpu_vendor: GpuVendor,
        cuda_version: str | None,
        compute_capability: str | None,
        rocm_version: str | None,
        gpu_architecture: str | None,
        update: bool,
    ) -> None:
        if gpu_vendor == "apple":
            from backend.runners.mflux import run_mflux_install_steps

            run_mflux_install_steps(self, loop, update)
            return
        run_engine_install_steps(
            self,
            loop,
            gpu_vendor,
            cuda_version,
            compute_capability,
            rocm_version,
            gpu_architecture,
            update,
        )


training_engine_manager = TrainingEngineManager()
