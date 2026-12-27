"""Lightweight background sampler for peak GPU VRAM and process-tree RAM during training."""

from __future__ import annotations

import contextlib
import threading
from collections.abc import Callable
from typing import Self

import psutil

from backend.system.profiler import _collect_gpus


def _sample_gpu_vram_used_mb() -> int | None:
    try:
        gpus, _ = _collect_gpus()
    except Exception:
        return None
    if not gpus:
        return None
    used_mb = int(gpus[0].vram_used_mb)
    return used_mb if used_mb > 0 else None


def _sample_process_tree_ram_mb(pid: int | None) -> int | None:
    if pid is None or pid <= 0:
        return None
    try:
        proc = psutil.Process(pid)
        total_bytes = int(proc.memory_info().rss)
        for child in proc.children(recursive=True):
            with contextlib.suppress(psutil.Error, OSError):
                total_bytes += int(child.memory_info().rss)
    except psutil.Error, OSError:
        return None
    ram_mb = int(total_bytes // (1024 * 1024))
    return ram_mb if ram_mb >= 1 else None


class PeakMemoryTracker:
    """Periodically sample peak VRAM and training process-tree RSS without blocking training."""

    def __init__(
        self,
        *,
        interval_sec: float = 5.0,
        pid_getter: Callable[[], int | None] | None = None,
    ) -> None:
        self._interval_sec = max(0.05, float(interval_sec))
        self._pid_getter = pid_getter
        self._stop_event = threading.Event()
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self._peak_vram_mb: int | None = None
        self._peak_ram_mb: int | None = None

    def sample_once(self) -> None:
        vram_mb = _sample_gpu_vram_used_mb()
        pid: int | None = None
        if self._pid_getter is not None:
            with contextlib.suppress(Exception):
                pid = self._pid_getter()
        ram_mb = _sample_process_tree_ram_mb(pid)

        with self._lock:
            if vram_mb is not None and (self._peak_vram_mb is None or vram_mb > self._peak_vram_mb):
                self._peak_vram_mb = vram_mb
            if ram_mb is not None and (self._peak_ram_mb is None or ram_mb > self._peak_ram_mb):
                self._peak_ram_mb = ram_mb

    def _run(self) -> None:
        while not self._stop_event.wait(self._interval_sec):
            self.sample_once()

    def start(self) -> None:
        if self._thread is not None:
            return
        self._stop_event.clear()
        self.sample_once()
        thread = threading.Thread(
            target=self._run,
            name="hw-peak-memory-tracker",
            daemon=True,
        )
        self._thread = thread
        thread.start()

    def stop(self) -> tuple[int | None, int | None]:
        self._stop_event.set()
        thread = self._thread
        self._thread = None
        if thread is not None and thread.is_alive():
            thread.join(timeout=2.0)
        self.sample_once()
        return self.snapshot()

    def snapshot(self) -> tuple[int | None, int | None]:
        with self._lock:
            return (self._peak_vram_mb, self._peak_ram_mb)

    def __enter__(self) -> Self:
        self.start()
        return self

    def __exit__(self, _exc_type: object, _exc: object, _tb: object) -> None:
        self.stop()


__all__ = ["PeakMemoryTracker"]
