from __future__ import annotations

import asyncio

from backend.installer_base import SubprocessInstallerManager
from backend.system.ml_runtime.installer import _InstallCancelledError, run_vlm_install_steps
from backend.system.schemas import GpuVendor, RuntimeInstallStatus


class MlRuntimeManager(SubprocessInstallerManager[RuntimeInstallStatus]):
    """Installs & manages an isolated Python 3.12 ML venv for VLM auto-tagging."""

    status_cls = RuntimeInstallStatus
    cancel_exception_cls = _InstallCancelledError
    default_cancel_reason = "Installation cancelled."
    default_stop_reason = "Installation cancelled by user."
    max_logs = 300
    snapshot_log_limit = 80
    tail_lines_limit = 5

    async def start_vlm_install(
        self,
        has_nvidia_gpu: bool = True,
        *,
        gpu_vendor: GpuVendor | None = None,
        cuda_version: str | None = None,
        compute_capability: str | None = None,
        rocm_version: str | None = None,
        gpu_architecture: str | None = None,
    ) -> RuntimeInstallStatus:
        effective_vendor: GpuVendor = (
            gpu_vendor if gpu_vendor is not None else ("nvidia" if has_nvidia_gpu else "cpu")
        )
        loop = asyncio.get_running_loop()
        return self._start_install_thread(
            loop=loop,
            initial_status=RuntimeInstallStatus(
                status="installing",
                progress=5,
                message="Preparing isolated Python 3.12 ML environment via uv...",
                error=None,
            ),
            thread_name="ml-runtime-installer",
            target=self._run_install_thread,
            args=(
                loop,
                effective_vendor,
                cuda_version,
                compute_capability,
                rocm_version,
                gpu_architecture,
            ),
        )

    def _run_cmd(
        self,
        loop: asyncio.AbstractEventLoop,
        args: list[str],
        step_msg: str,
        start_pct: int,
        end_pct: int,
    ) -> None:
        self._run_subprocess(
            loop,
            args,
            step_msg=step_msg,
            start_pct=start_pct,
            end_pct=end_pct,
        )

    def _run_install_thread(
        self,
        loop: asyncio.AbstractEventLoop,
        gpu_vendor: GpuVendor,
        cuda_version: str | None,
        compute_capability: str | None,
        rocm_version: str | None,
        gpu_architecture: str | None,
    ) -> None:
        run_vlm_install_steps(
            self,
            loop,
            gpu_vendor,
            cuda_version=cuda_version,
            compute_capability=compute_capability,
            rocm_version=rocm_version,
            gpu_architecture=gpu_architecture,
        )


ml_runtime_manager = MlRuntimeManager()
