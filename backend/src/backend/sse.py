"""Shared thread-safe Server-Sent Events (SSE) broker and response helpers."""

from __future__ import annotations

import asyncio
import contextlib
import json
import threading
from collections.abc import AsyncIterator, Callable
from typing import Any

from fastapi.responses import StreamingResponse

SSE_HEADERS: dict[str, str] = {
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}

DEFAULT_SSE_KEEPALIVE_SEC = 15.0
SSE_KEEPALIVE_CHUNK = ": keepalive\n\n"


def format_sse_data(event: dict[str, Any], *, ensure_ascii: bool = False) -> str:
    """Serialize a JSON-compatible event payload as a single SSE data frame."""
    return f"data: {json.dumps(event, ensure_ascii=ensure_ascii)}\n\n"


def sse_response(stream: AsyncIterator[str]) -> StreamingResponse:
    """Wrap an async SSE frame iterator in a StreamingResponse with standard headers."""
    return StreamingResponse(
        stream,
        media_type="text/event-stream",
        headers=dict(SSE_HEADERS),
    )


class EventBroker:
    """Thread-safe in-memory SSE pub-sub broker with terminal-event delivery guarantee."""

    def __init__(
        self,
        *,
        subscribers: set[asyncio.Queue[dict[str, Any]]] | None = None,
        is_terminal: Callable[[dict[str, Any]], bool] | None = None,
    ) -> None:
        self._subscribers: set[asyncio.Queue[dict[str, Any]]] = (
            subscribers if subscribers is not None else set()
        )
        self._lock = threading.Lock()
        self._is_terminal = is_terminal
        self._pending_threadsafe = 0

    @property
    def subscribers(self) -> set[asyncio.Queue[dict[str, Any]]]:
        return self._subscribers

    def has_subscribers(self) -> bool:
        with self._lock:
            return bool(self._subscribers)

    def add_subscriber(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        with self._lock:
            self._subscribers.add(queue)

    def remove_subscriber(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        with self._lock:
            self._subscribers.discard(queue)

    def publish(self, event: dict[str, Any], terminal: bool | None = None) -> None:
        """Deliver ``event`` to all subscribed queues on the owning event loop thread.

        When a subscriber queue is full and the event is terminal, evicts the oldest
        queued item so slow consumers never miss completion/error notifications.
        """
        evict_on_full = (
            terminal
            if terminal is not None
            else (self._is_terminal(event) if self._is_terminal is not None else False)
        )
        with self._lock:
            queues = list(self._subscribers)
        for queue in queues:
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                if evict_on_full:
                    with contextlib.suppress(asyncio.QueueEmpty):
                        queue.get_nowait()
                    with contextlib.suppress(asyncio.QueueFull):
                        queue.put_nowait(event)

    def _deliver_threadsafe(self, event: dict[str, Any], terminal: bool | None) -> None:
        try:
            self.publish(event, terminal)
        finally:
            with self._lock:
                self._pending_threadsafe = max(0, self._pending_threadsafe - 1)

    def publish_threadsafe(
        self,
        loop: asyncio.AbstractEventLoop | None,
        event: dict[str, Any],
        *,
        terminal: bool | None = None,
        fallback_direct: bool = False,
    ) -> None:
        """Safely deliver ``event`` onto ``loop`` from any thread."""
        if loop is not None and not loop.is_closed():
            try:
                running = asyncio.get_running_loop()
            except RuntimeError:
                running = None
            if running is loop:
                self.publish(event, terminal)
            else:
                with self._lock:
                    self._pending_threadsafe += 1
                try:
                    loop.call_soon_threadsafe(self._deliver_threadsafe, event, terminal)
                except RuntimeError:
                    with self._lock:
                        self._pending_threadsafe = max(0, self._pending_threadsafe - 1)
        elif fallback_direct:
            self.publish(event, terminal)

    async def stream(
        self,
        *,
        initial_event: Callable[[], tuple[dict[str, Any], bool]] | dict[str, Any],
        stop_on_event: Callable[[dict[str, Any]], bool] | None = None,
        stop_when_empty: Callable[[], bool] | None = None,
        final_event: Callable[[], dict[str, Any]] | None = None,
        drain_timeout_sec: float = 0.5,
        maxsize: int = 256,
        keepalive_sec: float = DEFAULT_SSE_KEEPALIVE_SEC,
        on_close: Callable[[], None] | None = None,
    ) -> AsyncIterator[str]:
        """Subscribe and yield SSE frames with keepalives until a terminal condition."""
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=maxsize)
        self.add_subscriber(queue)
        stop_check = stop_on_event or self._is_terminal
        terminal_sent = False
        try:
            if callable(initial_event):
                first_payload, should_stop = initial_event()
            else:
                first_payload, should_stop = initial_event, False
            yield format_sse_data(first_payload)
            if should_stop or (stop_check is not None and stop_check(first_payload)):
                return
            while True:
                is_done_now = stop_when_empty is not None and stop_when_empty()
                if is_done_now and queue.empty():
                    with self._lock:
                        has_pending = self._pending_threadsafe > 0
                    if has_pending:
                        await asyncio.sleep(0)
                        continue
                    timeout = min(keepalive_sec, drain_timeout_sec)
                else:
                    timeout = keepalive_sec
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=timeout)
                    yield format_sse_data(event)
                    if stop_check is not None and stop_check(event):
                        terminal_sent = True
                        break
                except TimeoutError:
                    if stop_when_empty is not None and stop_when_empty() and queue.empty():
                        with self._lock:
                            has_pending = self._pending_threadsafe > 0
                        if has_pending:
                            await asyncio.sleep(0)
                            continue
                        if final_event is not None and not terminal_sent:
                            yield format_sse_data(final_event())
                        break
                    yield SSE_KEEPALIVE_CHUNK
        finally:
            self.remove_subscriber(queue)
            if on_close is not None:
                on_close()


__all__ = [
    "DEFAULT_SSE_KEEPALIVE_SEC",
    "SSE_HEADERS",
    "SSE_KEEPALIVE_CHUNK",
    "EventBroker",
    "format_sse_data",
    "sse_response",
]
