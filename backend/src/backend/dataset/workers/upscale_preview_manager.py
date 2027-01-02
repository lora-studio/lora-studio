"""Non-destructive multi-model single-photo upscale preview & comparison manager."""

from __future__ import annotations

import asyncio
import contextlib
import shutil
import subprocess
import threading
import time
import uuid
from collections.abc import AsyncIterator, Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps

from backend.config import get_upscale_previews_dir
from backend.dataset import service
from backend.dataset.schemas import (
    DatasetItem,
    UpscalePreviewCandidate,
    UpscalePreviewSessionStatus,
    UpscalePreviewStartRequest,
)
from backend.dataset.workers.upscale_preview_runner import run_preview_model_subprocess
from backend.path_safety import safe_subpath, validate_safe_segment
from backend.process_utils import terminate_process_tree
from backend.runners.catalog.registry import get_dataset_models
from backend.sse import EventBroker
from backend.system.ml_runtime import format_exception
from backend.system.settings import get_app_settings
from backend.system.storage import resolve_worker_hf_repo, touch_model_usage

_PREVIEW_SESSION_TTL_SEC = 30 * 60
_MAX_COMPLETED_PREVIEW_SESSIONS = 16


def _is_preview_terminal_event(event: dict[str, Any]) -> bool:
    status_payload = event.get("status")
    return event.get("type") in ("done", "error") or (
        isinstance(status_payload, dict)
        and status_payload.get("status") in ("completed", "cancelled", "failed")
    )


@dataclass
class _PreviewSession:
    status: UpscalePreviewSessionStatus
    session_dir: Path
    source_path: Path
    candidate_paths: dict[str, Path]
    candidate_variant_ids: dict[str, str] = field(default_factory=dict)
    offline_first: bool = True
    process: subprocess.Popen[str] | None = None
    thread: threading.Thread | None = None
    subscribers: set[asyncio.Queue[dict[str, Any]]] = field(default_factory=set)
    cancelled: bool = False
    finished_at: float | None = None
    lock: threading.Lock = field(default_factory=threading.Lock)
    broker: EventBroker = field(init=False)

    def __post_init__(self) -> None:
        self.broker = EventBroker(
            subscribers=self.subscribers,
            is_terminal=_is_preview_terminal_event,
        )


class UpscalePreviewManager:
    """Thread-safe manager for isolated multi-upscaler preview generation and commit."""

    def __init__(self) -> None:
        self._sessions: dict[str, _PreviewSession] = {}
        self._sessions_lock = threading.Lock()

    def _broadcast(self, session: _PreviewSession, event: dict[str, Any]) -> None:
        session.broker.publish(event)

    def _broadcast_threadsafe(
        self,
        loop: asyncio.AbstractEventLoop,
        session: _PreviewSession,
        event: dict[str, Any],
    ) -> None:
        session.broker.publish_threadsafe(loop, event)

    def _status_dump(self, session: _PreviewSession) -> dict[str, Any]:
        with session.lock:
            return session.status.model_dump()

    def _get_session(self, dataset_id: str, item_id: str, session_id: str) -> _PreviewSession:
        validate_safe_segment(session_id, "session_id")
        with self._sessions_lock:
            session = self._sessions.get(session_id)
        if session is None:
            raise LookupError("Upscale preview session not found")
        if session.status.dataset_id != dataset_id or session.status.item_id != item_id:
            raise LookupError("Upscale preview session not found for this photo")
        return session

    def get_status(
        self, dataset_id: str, item_id: str, session_id: str
    ) -> UpscalePreviewSessionStatus:
        session = self._get_session(dataset_id, item_id, session_id)
        with session.lock:
            return session.status.model_copy(deep=True)

    def _prune_stale_sessions(self) -> None:
        now = time.monotonic()
        stale_dirs: list[Path] = []
        with self._sessions_lock:
            terminal: list[tuple[str, float, _PreviewSession]] = []
            for sid, sess in list(self._sessions.items()):
                with sess.lock:
                    is_done = sess.status.status in ("completed", "cancelled", "failed")
                    fin = sess.finished_at
                    has_subs = sess.broker.has_subscribers()
                if not is_done or has_subs or fin is None:
                    continue
                if (now - fin) >= _PREVIEW_SESSION_TTL_SEC:
                    self._sessions.pop(sid, None)
                    stale_dirs.append(sess.session_dir)
                else:
                    terminal.append((sid, fin, sess))
            if len(terminal) > _MAX_COMPLETED_PREVIEW_SESSIONS:
                terminal.sort(key=lambda entry: entry[1])
                excess = len(terminal) - _MAX_COMPLETED_PREVIEW_SESSIONS
                for sid, _fin, sess in terminal[:excess]:
                    self._sessions.pop(sid, None)
                    stale_dirs.append(sess.session_dir)
        for stale_dir in stale_dirs:
            shutil.rmtree(stale_dir, ignore_errors=True)

    def get_active_for_item(
        self, dataset_id: str, item_id: str
    ) -> UpscalePreviewSessionStatus | None:
        self._prune_stale_sessions()
        with self._sessions_lock:
            matching = [
                sess
                for sess in self._sessions.values()
                if sess.status.dataset_id == dataset_id and sess.status.item_id == item_id
            ]
        if not matching:
            return None
        session = matching[-1]
        with session.lock:
            return session.status.model_copy(deep=True)

    async def _discard_existing_for_item(self, dataset_id: str, item_id: str) -> None:
        with self._sessions_lock:
            matching_ids = [
                sid
                for sid, sess in self._sessions.items()
                if sess.status.dataset_id == dataset_id and sess.status.item_id == item_id
            ]
        for sid in matching_ids:
            await self.discard(dataset_id, item_id, sid)

    async def start(
        self, dataset_id: str, item_id: str, req: UpscalePreviewStartRequest
    ) -> UpscalePreviewSessionStatus:
        ds = await asyncio.to_thread(service.get_dataset, dataset_id)
        if ds is None:
            raise service.DatasetNotFoundError("Dataset not found")
        item = await asyncio.to_thread(service.get_item, dataset_id, item_id)
        if item is None:
            raise LookupError("Dataset item not found")
        source_path = await asyncio.to_thread(service.resolve_upscale_base_path, dataset_id, item)
        if not await asyncio.to_thread(source_path.is_file):
            raise FileNotFoundError(f"Source image missing: {source_path}")

        def _measure_base() -> tuple[int, int, int]:
            with Image.open(source_path) as raw:
                img = ImageOps.exif_transpose(raw)
                return int(img.width), int(img.height), int(source_path.stat().st_size)

        orig_w, orig_h, orig_size = await asyncio.to_thread(_measure_base)

        upscale_models = await asyncio.to_thread(lambda: get_dataset_models(task="upscale"))
        for model in req.models:
            validate_safe_segment(model, "model")
            if model not in upscale_models:
                raise ValueError(f"Unknown upscale model: {model}")

        await self._discard_existing_for_item(dataset_id, item_id)
        await asyncio.to_thread(self._prune_stale_sessions)

        session_id = uuid.uuid4().hex[:12]
        validate_safe_segment(session_id, "session_id")
        suffix = source_path.suffix or ".png"

        def _prepare_session_paths() -> tuple[Path, dict[str, Path]]:
            s_dir = safe_subpath(get_upscale_previews_dir(), session_id)
            s_dir.mkdir(parents=True, exist_ok=True)
            c_paths = {model: safe_subpath(s_dir, f"{model}{suffix}") for model in req.models}
            return s_dir, c_paths

        session_dir, candidate_paths = await asyncio.to_thread(_prepare_session_paths)

        candidates: list[UpscalePreviewCandidate] = []
        for model in req.models:
            candidates.append(UpscalePreviewCandidate(model=model, status="queued"))
            await asyncio.to_thread(
                touch_model_usage,
                resolve_worker_hf_repo("upscale", model),
                "upscale",
            )

        settings = await asyncio.to_thread(get_app_settings)
        status = UpscalePreviewSessionStatus(
            session_id=session_id,
            dataset_id=dataset_id,
            item_id=item_id,
            scale=req.scale,
            status="running",
            original_width=orig_w,
            original_height=orig_h,
            original_file_size=orig_size,
            message=f"Generating {len(candidates)} upscale preview(s)...",
            candidates=candidates,
        )
        session = _PreviewSession(
            status=status,
            session_dir=session_dir,
            source_path=source_path,
            candidate_paths=candidate_paths,
            offline_first=settings.hf_offline_first,
        )
        with self._sessions_lock:
            self._sessions[session_id] = session

        loop = asyncio.get_running_loop()
        thread = threading.Thread(
            target=self._run_preview_sequence,
            args=(loop, session),
            daemon=True,
            name=f"upscale-preview-{session_id}",
        )
        session.thread = thread
        try:
            thread.start()
        except Exception:
            session.thread = None
            with self._sessions_lock:
                self._sessions.pop(session_id, None)
            await asyncio.to_thread(shutil.rmtree, session_dir, True)
            raise
        return status.model_copy(deep=True)

    def _run_preview_sequence(
        self, loop: asyncio.AbstractEventLoop, session: _PreviewSession
    ) -> None:
        total = len(session.status.candidates)
        try:
            for idx in range(total):
                with session.lock:
                    if session.cancelled:
                        break
                    candidate = session.status.candidates[idx]
                    model_name = candidate.model
                    candidate.status = "running"
                    candidate.message = f"Starting {model_name}..."
                    session.status.message = f"Running {model_name} ({idx + 1}/{total})..."
                    snap = session.status.model_dump()
                self._broadcast_threadsafe(loop, session, {"type": "status", "status": snap})

                target_path = session.candidate_paths[model_name]
                t0 = time.monotonic()
                ok, err_msg = self._run_single_model(loop, session, idx, model_name, target_path)
                elapsed_ms = max(1, int(round((time.monotonic() - t0) * 1000)))

                saved_variant = None
                if ok:
                    with session.lock:
                        cancelled_now = session.cancelled
                    if not cancelled_now and target_path.is_file():
                        try:
                            saved_variant = service.save_item_upscale_variant(
                                session.status.dataset_id,
                                session.status.item_id,
                                model=model_name,
                                scale=session.status.scale,
                                rendered_path=target_path,
                                elapsed_ms=elapsed_ms,
                            )
                        except LookupError:
                            with session.lock:
                                session.cancelled = True
                            ok = False
                            err_msg = "Photo was deleted while preview was running."
                        except Exception as save_exc:
                            ok = False
                            err_msg = format_exception(save_exc)

                should_unlink = False
                with session.lock:
                    cand = session.status.candidates[idx]
                    if session.cancelled:
                        cand.status = "cancelled"
                        cand.message = "Cancelled"
                        should_unlink = True
                    elif ok and saved_variant is not None:
                        session.candidate_variant_ids[model_name] = saved_variant.id
                        cand.status = "completed"
                        cand.variant_id = saved_variant.id
                        cand.width = saved_variant.width
                        cand.height = saved_variant.height
                        cand.file_size = saved_variant.file_size
                        cand.elapsed_ms = elapsed_ms
                        cand.preview_url = saved_variant.image_url
                        cand.message = f"{saved_variant.width}×{saved_variant.height}"
                        cand.error = None
                    else:
                        should_unlink = True
                        cand.status = "failed"
                        cand.error = err_msg or f"{model_name} failed to produce preview"
                        cand.message = cand.error
                    snap = session.status.model_dump()
                if should_unlink:
                    target_path.unlink(missing_ok=True)
                self._broadcast_threadsafe(loop, session, {"type": "status", "status": snap})

            with session.lock:
                if session.cancelled:
                    for cand in session.status.candidates:
                        if cand.status in ("queued", "running"):
                            cand.status = "cancelled"
                    session.status.status = "cancelled"
                    session.status.message = "Preview generation cancelled and VRAM released."
                    event_type = "status"
                else:
                    completed_count = sum(
                        1 for c in session.status.candidates if c.status == "completed"
                    )
                    if completed_count > 0:
                        session.status.status = "completed"
                        session.status.message = (
                            f"Generated {completed_count}/{total} upscale preview(s)."
                        )
                        event_type = "done"
                    else:
                        first_err = next(
                            (c.error for c in session.status.candidates if c.error),
                            "All upscale previews failed.",
                        )
                        session.status.status = "failed"
                        session.status.error = first_err
                        session.status.message = first_err
                        event_type = "error"
                session.finished_at = time.monotonic()
                snap = session.status.model_dump()
            self._broadcast_threadsafe(loop, session, {"type": event_type, "status": snap})
        except Exception as exc:
            err = format_exception(exc)
            with session.lock:
                session.status.status = "failed"
                session.status.error = err
                session.status.message = err
                session.finished_at = time.monotonic()
                snap = session.status.model_dump()
            self._broadcast_threadsafe(loop, session, {"type": "error", "status": snap})

    def _run_single_model(
        self,
        loop: asyncio.AbstractEventLoop,
        session: _PreviewSession,
        candidate_idx: int,
        model_name: str,
        target_path: Path,
    ) -> tuple[bool, str | None]:
        return run_preview_model_subprocess(
            loop,
            session,
            candidate_idx,
            model_name,
            target_path,
            self._broadcast_threadsafe,
        )

    async def stop(
        self, dataset_id: str, item_id: str, session_id: str
    ) -> UpscalePreviewSessionStatus:
        session = self._get_session(dataset_id, item_id, session_id)
        with session.lock:
            session.cancelled = True
            proc = session.process
        if proc is not None and proc.poll() is None:
            await asyncio.to_thread(terminate_process_tree, proc, 5.0)
        with session.lock:
            for cand in session.status.candidates:
                if cand.status in ("queued", "running"):
                    cand.status = "cancelled"
            if session.status.status == "running":
                session.status.status = "cancelled"
                session.status.message = "Preview generation cancelled and VRAM released."
                session.finished_at = time.monotonic()
            snap = session.status.model_dump()
            copy = session.status.model_copy(deep=True)
        self._broadcast(session, {"type": "status", "status": snap})
        return copy

    async def discard(self, dataset_id: str, item_id: str, session_id: str) -> None:
        validate_safe_segment(session_id, "session_id")
        with self._sessions_lock:
            session = self._sessions.get(session_id)
        if session is None:
            return
        if session.status.dataset_id != dataset_id or session.status.item_id != item_id:
            return
        with session.lock:
            session.cancelled = True
            proc = session.process
            worker_thread = session.thread
        if proc is not None and proc.poll() is None:
            await asyncio.to_thread(terminate_process_tree, proc, 5.0)
        if (
            worker_thread is not None
            and worker_thread is not threading.current_thread()
            and worker_thread.is_alive()
        ):
            await asyncio.to_thread(worker_thread.join, 5.0)
        with self._sessions_lock:
            self._sessions.pop(session_id, None)
        with session.lock:
            if session.status.status == "running":
                session.status.status = "cancelled"
            snap = session.status.model_dump()
        self._broadcast(session, {"type": "status", "status": snap})
        await asyncio.to_thread(shutil.rmtree, session.session_dir, True)

    def resolve_candidate_image(
        self, dataset_id: str, item_id: str, session_id: str, model: str
    ) -> Path:
        validate_safe_segment(model, "model")
        session = self._get_session(dataset_id, item_id, session_id)
        with session.lock:
            cand = next((c for c in session.status.candidates if c.model == model), None)
            if cand is None:
                raise LookupError(f"Unknown preview model: {model}")
            if cand.status != "completed":
                raise FileNotFoundError(f"Preview image for {model} is not ready")
            variant_id = session.candidate_variant_ids.get(model) or cand.variant_id
            candidate_path = session.candidate_paths.get(model)
        if variant_id:
            return service.resolve_variant_image(dataset_id, item_id, variant_id)
        if candidate_path is None or not candidate_path.is_file():
            raise FileNotFoundError(f"Preview image missing on disk for {model}")
        resolved = candidate_path.resolve()
        if not resolved.is_relative_to(session.session_dir.resolve()):
            raise ValueError("Preview path escapes session directory")
        return resolved

    async def apply(
        self, dataset_id: str, item_id: str, session_id: str, model: str
    ) -> DatasetItem:
        validate_safe_segment(model, "model")
        session = self._get_session(dataset_id, item_id, session_id)
        with session.lock:
            is_running = session.status.status == "running"
            variant_id = session.candidate_variant_ids.get(model)
        if is_running:
            await self.stop(dataset_id, item_id, session_id)

        if not variant_id:
            with session.lock:
                cand = next((c for c in session.status.candidates if c.model == model), None)
                if cand is None:
                    raise LookupError(f"Unknown preview model: {model}")
                if cand.status != "completed":
                    raise FileNotFoundError(f"Preview image for {model} is not ready")
                variant_id = cand.variant_id
        if not variant_id:
            raise FileNotFoundError(f"Preview variant for {model} is not ready")

        updated = await asyncio.to_thread(
            service.activate_item_variant,
            dataset_id,
            item_id,
            variant_id,
        )
        await self.discard(dataset_id, item_id, session_id)
        return updated

    async def subscribe(self, dataset_id: str, item_id: str, session_id: str) -> AsyncIterator[str]:
        session = self._get_session(dataset_id, item_id, session_id)

        def _initial_event() -> tuple[dict[str, Any], bool]:
            with session.lock:
                snap = session.status.model_dump()
                is_done = session.status.status in ("completed", "cancelled", "failed")
            return {"type": "status", "status": snap}, is_done

        def _is_done() -> bool:
            with session.lock:
                return session.status.status in ("completed", "cancelled", "failed")

        async for chunk in session.broker.stream(
            initial_event=_initial_event,
            stop_on_event=_is_preview_terminal_event,
            stop_when_empty=_is_done,
            final_event=lambda: {"type": "status", "status": self._status_dump(session)},
            maxsize=256,
        ):
            yield chunk

    def list_active_sessions(self) -> list[UpscalePreviewSessionStatus]:
        self._prune_stale_sessions()
        with self._sessions_lock:
            sessions = list(self._sessions.values())
        active: list[UpscalePreviewSessionStatus] = []
        for session in sessions:
            with session.lock:
                if session.status.status == "running" and not session.cancelled:
                    active.append(session.status.model_copy(deep=True))
        return active

    async def stop_all_active(self) -> int:
        with self._sessions_lock:
            entries = [
                (sess.status.dataset_id, sess.status.item_id, sid, sess)
                for sid, sess in self._sessions.items()
            ]
        active_count = 0
        for dataset_id, item_id, sid, sess in entries:
            with sess.lock:
                if sess.status.status == "running" and not sess.cancelled:
                    active_count += 1
            await self.discard(dataset_id, item_id, sid)
        return active_count

    async def discard_for_dataset(self, dataset_id: str) -> None:
        with self._sessions_lock:
            targets = [
                (sess.status.item_id, sid)
                for sid, sess in self._sessions.items()
                if sess.status.dataset_id == dataset_id
            ]
        for item_id, sid in targets:
            await self.discard(dataset_id, item_id, sid)

    async def discard_for_items(self, dataset_id: str, item_ids: Iterable[str]) -> None:
        """Cancel and discard any preview sessions targeting ``item_ids``."""
        target_ids = set(item_ids)
        if not target_ids:
            return
        with self._sessions_lock:
            targets = [
                (sess.status.item_id, sid)
                for sid, sess in self._sessions.items()
                if sess.status.dataset_id == dataset_id and sess.status.item_id in target_ids
            ]
        for item_id, sid in targets:
            await self.discard(dataset_id, item_id, sid)

    async def discard_running_for_item(self, dataset_id: str, item_id: str) -> None:
        """Cancel and discard only running (or still-alive) preview sessions for an item."""
        with self._sessions_lock:
            targets: list[str] = []
            for sid, sess in self._sessions.items():
                if sess.status.dataset_id != dataset_id or sess.status.item_id != item_id:
                    continue
                with sess.lock:
                    is_live = sess.status.status == "running" or (
                        sess.thread is not None and sess.thread.is_alive()
                    )
                if is_live:
                    targets.append(sid)
        for sid in targets:
            await self.discard(dataset_id, item_id, sid)

    def sync_for_item_variants(self, dataset_id: str, item_id: str) -> None:
        """Refresh completed preview session metadata from persisted item variants."""
        with self._sessions_lock:
            targets = [
                (sid, sess)
                for sid, sess in self._sessions.items()
                if sess.status.dataset_id == dataset_id and sess.status.item_id == item_id
            ]
        if not targets:
            return

        try:
            variants_resp = service.list_item_variants(dataset_id, item_id)
        except LookupError:
            stale_dirs: list[Path] = []
            with self._sessions_lock:
                for sid, sess in targets:
                    popped = self._sessions.pop(sid, None)
                    if popped is not None:
                        stale_dirs.append(sess.session_dir)
            for stale_dir in stale_dirs:
                shutil.rmtree(stale_dir, ignore_errors=True)
            return

        variants_by_id = {v.id: v for v in variants_resp.variants}
        stale_dirs = []
        for sid, sess in targets:
            with sess.lock:
                if sess.status.status == "running":
                    continue
                sess.status.original_width = variants_resp.original_width
                sess.status.original_height = variants_resp.original_height
                sess.status.original_file_size = variants_resp.original_file_size
                valid_completed = 0
                for cand in sess.status.candidates:
                    if cand.status != "completed" or not cand.variant_id:
                        continue
                    variant = variants_by_id.get(cand.variant_id)
                    if variant is not None:
                        cand.width = variant.width
                        cand.height = variant.height
                        cand.file_size = variant.file_size
                        cand.message = f"{variant.width}×{variant.height}"
                        valid_completed += 1
                    else:
                        cand.status = "cancelled"
                        cand.variant_id = None
                        cand.preview_url = None
                        cand.message = "Removed"
            if valid_completed == 0:
                with self._sessions_lock:
                    popped = self._sessions.pop(sid, None)
                    if popped is not None:
                        stale_dirs.append(sess.session_dir)
        for stale_dir in stale_dirs:
            shutil.rmtree(stale_dir, ignore_errors=True)

    def cleanup_orphaned_previews(self) -> None:
        previews_dir = get_upscale_previews_dir()
        for child in previews_dir.iterdir():
            if child.is_dir():
                shutil.rmtree(child, ignore_errors=True)
            else:
                with contextlib.suppress(OSError):
                    child.unlink(missing_ok=True)


upscale_preview_manager = UpscalePreviewManager()
