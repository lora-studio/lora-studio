from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import signal
import sqlite3
import sys
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.config import APP_NAME, APP_VERSION
from backend.dataset.media.thumbnails import shutdown_thumbnail_executor
from backend.dataset.media.video_media import shutdown_video_media_executor
from backend.dataset.router import router as dataset_router
from backend.dataset.service.trash import purge_expired_trashed_datasets
from backend.dataset.service.video_edit import shutdown_keyframe_sessions
from backend.dataset.workers.autocrop_manager import autocrop_manager
from backend.dataset.workers.autotag_manager import autotag_manager
from backend.dataset.workers.upscale_manager import upscale_manager
from backend.dataset.workers.upscale_preview_manager import upscale_preview_manager
from backend.dataset.workers.video_caption_manager import video_caption_manager
from backend.dataset.workers.video_fps_manager import video_fps_manager
from backend.dataset.workers.video_split_manager import video_split_manager
from backend.dataset.workers.worker_runs import (
    cleanup_orphaned_worker_artifacts,
    reconcile_orphaned_worker_runs,
)
from backend.db import init_db
from backend.runners.catalog.registry_sync import run_startup_catalog_sync
from backend.runners.compare.manager import training_comparison_manager
from backend.runners.engine_installer import training_engine_manager
from backend.runners.jobs import training_manager
from backend.runners.remote.router import router as remote_router
from backend.runners.router import router as training_router
from backend.system.auth import ApiTokenAuthMiddleware
from backend.system.ml_runtime import ml_runtime_manager
from backend.system.models import ensure_initial_model_discovery
from backend.system.router import router as system_router

_LOCAL_ORIGIN_REGEX = r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$|^tauri://localhost$|^https?://tauri\.localhost$"
_TRASH_SWEEP_INTERVAL_SECONDS = 6 * 3600
logger = logging.getLogger(__name__)


async def _trash_sweep_loop(stop_event: asyncio.Event) -> None:
    while not stop_event.is_set():
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=_TRASH_SWEEP_INTERVAL_SECONDS)
            break
        except TimeoutError:
            try:
                await asyncio.to_thread(purge_expired_trashed_datasets)
            except (sqlite3.Error, OSError) as exc:
                logger.warning("Scheduled trash sweep failed: %s", exc)


def _extra_cors_origins() -> list[str]:
    raw = os.environ.get("LORA_STUDIO_CORS_ORIGINS", "")
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


_stdin_eof_watcher_lock = threading.Lock()
_stdin_eof_watcher_started = False


def _detach_stdin_for_eof_watch() -> int | None:
    stdin_stream = sys.stdin
    if stdin_stream is None:
        return None
    try:
        stdin_fd = stdin_stream.fileno()
    except AttributeError, OSError, ValueError:
        return None

    try:
        watch_fd = os.dup(stdin_fd)
    except OSError:
        return None

    os.set_inheritable(watch_fd, False)
    try:
        devnull_fd = os.open(os.devnull, os.O_RDONLY)
        try:
            os.dup2(devnull_fd, stdin_fd)
        finally:
            os.close(devnull_fd)
        if sys.platform == "win32" and stdin_fd == 0:
            import ctypes
            import msvcrt

            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel32.SetStdHandle.argtypes = [ctypes.c_uint32, ctypes.c_void_p]
            kernel32.SetStdHandle.restype = ctypes.c_int
            std_input_handle = ctypes.c_uint32(-10 & 0xFFFFFFFF)
            kernel32.SetStdHandle(std_input_handle, ctypes.c_void_p(msvcrt.get_osfhandle(0)))
    except OSError:
        with contextlib.suppress(OSError):
            os.close(watch_fd)
        return None
    return watch_fd


def _start_stdin_eof_watcher(stop_event: threading.Event) -> None:
    global _stdin_eof_watcher_started
    if os.environ.get("LORA_STUDIO_SHUTDOWN_ON_STDIN_EOF") != "1":
        return
    with _stdin_eof_watcher_lock:
        if _stdin_eof_watcher_started:
            return
        watch_fd = _detach_stdin_for_eof_watch()
        if watch_fd is None:
            return
        _stdin_eof_watcher_started = True

    def _watch() -> None:
        try:
            with contextlib.suppress(OSError):
                while os.read(watch_fd, 1):
                    pass
        finally:
            with contextlib.suppress(OSError):
                os.close(watch_fd)
        if not stop_event.is_set():
            with contextlib.suppress(OSError, ValueError):
                signal.raise_signal(signal.SIGINT)

    threading.Thread(
        target=_watch,
        name="desktop-stdin-eof-watcher",
        daemon=True,
    ).start()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    lifespan_exiting = threading.Event()
    _start_stdin_eof_watcher(lifespan_exiting)
    init_db()
    upscale_preview_manager.cleanup_orphaned_previews()
    shutdown_keyframe_sessions()
    cleanup_orphaned_worker_artifacts()
    reconcile_orphaned_worker_runs()
    training_manager.reconcile_orphaned_jobs()
    try:
        await asyncio.to_thread(purge_expired_trashed_datasets)
    except (sqlite3.Error, OSError) as exc:
        logger.warning("Startup trash sweep failed: %s", exc)
    trash_sweep_stop = asyncio.Event()
    trash_sweep_task = asyncio.create_task(_trash_sweep_loop(trash_sweep_stop))
    discovery_cancel = threading.Event()
    discovery_task: asyncio.Task[None] | None = None
    if os.environ.get("LORA_STUDIO_DISABLE_AUTO_DISCOVERY") != "1":
        discovery_task = asyncio.create_task(
            asyncio.to_thread(ensure_initial_model_discovery, discovery_cancel)
        )
    catalog_sync_cancel = threading.Event()
    catalog_sync_task: asyncio.Task[object] | None = None
    if os.environ.get("LORA_STUDIO_DISABLE_AUTO_CATALOG_SYNC") != "1":
        catalog_sync_task = asyncio.create_task(
            asyncio.to_thread(run_startup_catalog_sync, catalog_sync_cancel)
        )
    try:
        yield
    finally:
        lifespan_exiting.set()
        trash_sweep_stop.set()
        trash_sweep_task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await asyncio.wait_for(trash_sweep_task, timeout=3.0)
        discovery_cancel.set()
        if discovery_task is not None:
            discovery_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await asyncio.wait_for(discovery_task, timeout=3.0)
        catalog_sync_cancel.set()
        if catalog_sync_task is not None:
            catalog_sync_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await asyncio.wait_for(catalog_sync_task, timeout=3.0)
        await asyncio.gather(
            training_manager.stop_all_active(),
            training_comparison_manager.stop_all_active(),
            autotag_manager.stop_all_active(),
            autocrop_manager.stop_all_active(),
            upscale_manager.stop_all_active(),
            upscale_preview_manager.stop_all_active(),
            video_split_manager.stop_all_active(),
            video_fps_manager.stop_all_active(),
            video_caption_manager.stop_all_active(),
            ml_runtime_manager.stop_install(reason="Installation cancelled on app exit."),
            training_engine_manager.stop_install(reason="Installation cancelled on app exit."),
            return_exceptions=True,
        )
        shutdown_thumbnail_executor()
        shutdown_video_media_executor()
        shutdown_keyframe_sessions()


def create_app() -> FastAPI:
    app = FastAPI(
        title=APP_NAME,
        version=APP_VERSION,
        description="Local-first studio for Photo LoRA dataset preparation and training.",
        lifespan=lifespan,
    )

    app.add_middleware(ApiTokenAuthMiddleware)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=_extra_cors_origins(),
        allow_origin_regex=_LOCAL_ORIGIN_REGEX,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition", "Content-Range", "Accept-Ranges", "Content-Length"],
    )

    app.include_router(system_router)
    app.include_router(remote_router)
    app.include_router(dataset_router)
    app.include_router(training_router)

    # Static WebUI bundle serving (explicit LORA_STUDIO_DIST or built repo apps/web/dist)
    dist_path = _resolve_webui_dist_dir()
    if dist_path is not None:
        assets_dir = dist_path / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        index_file = dist_path / "index.html"

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str) -> FileResponse:
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Not found")
            candidate = (dist_path / full_path).resolve()
            if full_path and candidate.is_file() and candidate.is_relative_to(dist_path):
                return FileResponse(candidate)
            if not index_file.is_file():
                raise HTTPException(status_code=404, detail="Web UI index not found")
            return FileResponse(index_file)

    return app


def _resolve_webui_dist_dir() -> Path | None:
    """Resolve static WebUI directory from LORA_STUDIO_DIST or local monorepo build."""
    dist_env = os.environ.get("LORA_STUDIO_DIST", "").strip()
    if dist_env:
        dist_path = Path(dist_env).expanduser().resolve()
        return dist_path if dist_path.is_dir() else None

    with contextlib.suppress(IndexError, OSError):
        repo_dist = (Path(__file__).resolve().parents[3] / "apps" / "web" / "dist").resolve()
        if (repo_dist / "index.html").is_file():
            return repo_dist
    return None


app = create_app()
