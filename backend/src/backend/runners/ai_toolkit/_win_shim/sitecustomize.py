"""Stdlib-only sitecustomize shim that caps CUDA pinned memory inside ai-toolkit on Windows.

PyTorch 2.11+cu128 on Windows WDDM leaves cudaErrorMemoryAllocation stuck in the CUDA error state
after a failed pin_memory() (cudaHostAlloc) call, even when ai-toolkit catches RuntimeError.
The next unrelated CUDA kernel launch then crashes with `CUDA error: out of memory` despite
plenty of free VRAM. Capping live pinned bytes prevents triggering that failure path.
"""

from __future__ import annotations

import contextlib
import os
import threading
import weakref
from typing import Any

PIN_LIMIT_ENV_VAR = "LORA_STUDIO_MAX_PINNED_RAM_MB"


def install_pin_memory_guard(torch_module: Any, max_pinned_bytes: int) -> dict[str, int]:
    """Wrap torch.Tensor.pin_memory with a thread-safe cumulative byte budget."""
    orig_pin = torch_module.Tensor.pin_memory
    if getattr(orig_pin, "_lora_studio_pin_guarded", False):
        return getattr(orig_pin, "_lora_studio_pin_state", {})

    lock = threading.Lock()
    state: dict[str, int] = {"pinned_bytes": 0, "skipped": 0, "exhausted": 0}

    def _on_release(nbytes: int) -> None:
        with lock:
            state["pinned_bytes"] = max(0, state["pinned_bytes"] - nbytes)

    def guarded_pin_memory(self: Any, *args: Any, **kwargs: Any) -> Any:
        if self.device.type != "cpu" or self.is_pinned():
            return orig_pin(self, *args, **kwargs)

        nbytes = int(self.numel()) * int(self.element_size())
        with lock:
            if state["exhausted"] or (state["pinned_bytes"] + nbytes) > max_pinned_bytes:
                state["skipped"] += 1
                return self
            state["pinned_bytes"] += nbytes

        try:
            result = orig_pin(self, *args, **kwargs)
        except RuntimeError:
            with lock:
                state["pinned_bytes"] = max(0, state["pinned_bytes"] - nbytes)
                state["exhausted"] = 1
                state["skipped"] += 1
            return self

        with contextlib.suppress(TypeError):
            weakref.finalize(result, _on_release, nbytes)
        return result

    guarded_pin_memory._lora_studio_pin_guarded = True
    guarded_pin_memory._lora_studio_pin_state = state
    torch_module.Tensor.pin_memory = guarded_pin_memory
    return state


def _auto_install() -> None:
    raw = os.environ.get(PIN_LIMIT_ENV_VAR, "").strip()
    if not raw:
        return
    try:
        limit_mb = int(raw)
    except ValueError:
        return
    if limit_mb <= 0:
        return

    try:
        import torch
    except ImportError:
        return

    install_pin_memory_guard(torch, limit_mb * 1024 * 1024)


_auto_install()
