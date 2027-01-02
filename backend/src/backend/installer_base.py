"""Shared subprocess installer lifecycle and SSE progress manager base class."""

from __future__ import annotations

import asyncio
import contextlib
import os
import subprocess
import sys
import threading
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Protocol

from backend.process_utils import (
    apply_no_color_env,
    apply_package_cache_env,
    clean_subprocess_line,
    strip_inherited_python_env,
    terminate_process_tree,
)
from backend.sse import EventBroker

InstallStatusLiteral = Literal["idle", "installing", "ready", "failed"]


class InstallStatusModel(Protocol):
    status: InstallStatusLiteral
    progress: int
    message: str
    error: str | None

    def model_copy(self) -> Any: ...
    def model_dump(self) -> dict[str, Any]: ...


class InstallCancelledError(RuntimeError):
    """Raised internally when a user or app shutdown cancels a running installation."""


def _is_install_terminal_event(event: dict[str, Any]) -> bool:
    status_payload = event.get("status")
    return event.get("type") in ("done", "error") or (
        isinstance(status_payload, dict) and status_payload.get("status") in ("ready", "failed")
    )


@dataclass
class InstallerState[StatusT: InstallStatusModel]:
    status: StatusT
    cancel_reason: str = "Installation cancelled."
    logs: list[str] = field(default_factory=list)
    subscribers: set[asyncio.Queue[dict[str, Any]]] = field(default_factory=set)
    process: subprocess.Popen[str] | None = None
    thread: threading.Thread | None = None
    loop: asyncio.AbstractEventLoop | None = None
    cancelled: bool = False
    lock: threading.Lock = field(default_factory=threading.Lock)
    broker: EventBroker = field(init=False)

    def __post_init__(self) -> None:
        self.broker = EventBroker(
            subscribers=self.subscribers,
            is_terminal=_is_install_terminal_event,
        )


class SubprocessInstallerManager[StatusT: InstallStatusModel]:
    """Thread-safe base class for isolated uv/pip subprocess installers with SSE streaming."""

    status_cls: type[StatusT]
    cancel_exception_cls: type[RuntimeError] = InstallCancelledError
    default_cancel_reason: str = "Installation cancelled."
    default_stop_reason: str = "Installation cancelled by user."
    max_logs: int = 300
    snapshot_log_limit: int = 80
    tail_lines_limit: int = 5
    extra_env: dict[str, str] = {}

    def __init__(self) -> None:
        self._state: InstallerState[StatusT] = InstallerState(
            status=self.status_cls(),
            cancel_reason=self.default_cancel_reason,
        )

    def get_status(self) -> StatusT:
        with self._state.lock:
            return self._state.status.model_copy()

    def get_recent_logs(self, limit: int = 120) -> list[str]:
        with self._state.lock:
            return list(self._state.logs[-limit:])

    def is_installing(self) -> bool:
        with self._state.lock:
            return self._state.status.status == "installing"

    def _emit(self, loop: asyncio.AbstractEventLoop | None, event: dict[str, Any]) -> None:
        self._state.broker.publish_threadsafe(loop, event)

    def _append_log(self, loop: asyncio.AbstractEventLoop, line: str) -> None:
        with self._state.lock:
            self._state.logs.append(line)
            if len(self._state.logs) > self.max_logs:
                self._state.logs = self._state.logs[-self.max_logs :]
        self._emit(loop, {"type": "log", "line": line})

    def _apply_status_update(
        self,
        loop: asyncio.AbstractEventLoop,
        *,
        status: InstallStatusLiteral | None = None,
        progress: int | None = None,
        message: str | None = None,
        error: str | None = None,
        mutate: Callable[[StatusT], None] | None = None,
    ) -> dict[str, Any]:
        with self._state.lock:
            if status is not None:
                self._state.status.status = status
            if mutate is not None:
                mutate(self._state.status)
            if progress is not None:
                self._state.status.progress = progress
            if message is not None:
                self._state.status.message = message
            if error is not None:
                self._state.status.error = error
            snap = self._state.status.model_dump()
        self._emit(loop, {"type": "status", "status": snap})
        return snap

    def _update_status(
        self,
        loop: asyncio.AbstractEventLoop,
        *,
        status: InstallStatusLiteral | None = None,
        progress: int | None = None,
        message: str | None = None,
        error: str | None = None,
    ) -> dict[str, Any]:
        return self._apply_status_update(
            loop,
            status=status,
            progress=progress,
            message=message,
            error=error,
        )

    def _start_install_thread(
        self,
        *,
        loop: asyncio.AbstractEventLoop,
        initial_status: StatusT,
        thread_name: str,
        target: Callable[..., None],
        args: tuple[Any, ...],
    ) -> StatusT:
        with self._state.lock:
            if self._state.status.status == "installing" or (
                self._state.thread is not None and self._state.thread.is_alive()
            ):
                return self._state.status.model_copy()

            self._state.logs.clear()
            self._state.cancelled = False
            self._state.cancel_reason = self.default_cancel_reason
            self._state.loop = loop
            self._state.status = initial_status
            thread = threading.Thread(
                target=target,
                args=args,
                daemon=True,
                name=thread_name,
            )
            self._state.thread = thread
            initial = self._state.status.model_copy()

        thread.start()
        return initial

    def _run_subprocess(
        self,
        loop: asyncio.AbstractEventLoop,
        args: list[str],
        *,
        step_msg: str,
        start_pct: int,
        end_pct: int,
        cwd: Path | None = None,
        mutate_start: Callable[[StatusT], None] | None = None,
    ) -> None:
        with self._state.lock:
            if self._state.cancelled:
                raise self.cancel_exception_cls(self._state.cancel_reason)

        self._apply_status_update(
            loop,
            progress=start_pct,
            message=step_msg,
            mutate=mutate_start,
        )
        self._append_log(loop, f"$ {' '.join(args)}")

        env = apply_package_cache_env(
            strip_inherited_python_env(apply_no_color_env(dict(os.environ)))
        )
        env["PYTHONUNBUFFERED"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        if self.extra_env:
            env.update(self.extra_env)

        creationflags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
        proc: subprocess.Popen[str] | None = None
        try:
            proc = subprocess.Popen(
                args,
                cwd=str(cwd) if cwd is not None else None,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                env=env,
                creationflags=creationflags,
            )
            with self._state.lock:
                if self._state.cancelled:
                    self._state.process = None
                    should_abort = True
                    reason = self._state.cancel_reason
                else:
                    self._state.process = proc
                    should_abort = False
                    reason = ""
            if should_abort:
                terminate_process_tree(proc)
                raise self.cancel_exception_cls(reason)

            pct = start_pct
            tail_lines: list[str] = []
            if proc.stdout is None:
                raise RuntimeError("Installer subprocess stdout pipe was not attached.")
            for raw in proc.stdout:
                line = clean_subprocess_line(raw)
                if not line:
                    continue
                self._append_log(loop, line)
                tail_lines.append(line)
                if len(tail_lines) > self.tail_lines_limit:
                    tail_lines = tail_lines[-self.tail_lines_limit :]
                if pct < end_pct:
                    pct = min(end_pct, pct + 1)
                    self._update_status(loop, progress=pct, message=line[:140])

            rc = proc.wait()
            with self._state.lock:
                if self._state.cancelled:
                    raise self.cancel_exception_cls(self._state.cancel_reason)
            if rc != 0:
                detail = " | ".join(line.strip() for line in tail_lines[-3:] if line.strip())
                suffix = f" — {detail}" if detail else ""
                raise RuntimeError(f"Command failed with exit code {rc}{suffix}")
        finally:
            if proc is not None:
                if proc.poll() is None:
                    terminate_process_tree(proc)
                if proc.stdout is not None:
                    with contextlib.suppress(OSError):
                        proc.stdout.close()
            with self._state.lock:
                if self._state.process is proc:
                    self._state.process = None

    def _on_stop_status(self, status: StatusT, reason: str) -> None:
        status.status = "failed"
        status.message = reason
        status.error = "Cancelled"

    async def stop_install(self, reason: str | None = None) -> bool:
        effective_reason = reason if reason is not None else self.default_stop_reason
        with self._state.lock:
            proc = self._state.process
            installing = self._state.status.status == "installing" or (
                self._state.thread is not None and self._state.thread.is_alive()
            )
            if not installing:
                return False
            self._state.cancelled = True
            self._state.cancel_reason = effective_reason
            loop = self._state.loop
        if proc is not None and proc.poll() is None:
            await asyncio.to_thread(terminate_process_tree, proc, 5.0)
        with self._state.lock:
            self._on_stop_status(self._state.status, effective_reason)
            snap = self._state.status.model_dump()
        self._emit(loop or asyncio.get_running_loop(), {"type": "error", "status": snap})
        return True

    def reset_for_tests(self) -> None:
        with self._state.lock:
            self._state.status = self.status_cls()
            self._state.logs.clear()
            self._state.cancelled = False
            self._state.process = None
            self._state.thread = None
            self._state.loop = None

    async def subscribe(self) -> AsyncIterator[str]:
        def _build_initial() -> tuple[dict[str, Any], bool]:
            with self._state.lock:
                status_snap = self._state.status.model_dump()
                logs_snap = list(self._state.logs[-self.snapshot_log_limit :])
                current_status = self._state.status.status
            snap = {"type": "snapshot", "status": status_snap, "logs": logs_snap}
            return snap, current_status in ("idle", "ready", "failed")

        async for chunk in self._state.broker.stream(
            initial_event=_build_initial,
            stop_on_event=lambda event: event.get("type") in ("done", "error"),
            maxsize=256,
        ):
            yield chunk


__all__ = [
    "InstallCancelledError",
    "InstallStatusLiteral",
    "InstallStatusModel",
    "InstallerState",
    "SubprocessInstallerManager",
]
