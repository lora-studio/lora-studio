"""Startup compatibility shim for Windows AMD ROCm PyTorch subprocesses.

Activated only on Windows when ``LORA_STUDIO_ROCM_WIN_SHIM=1``. Pure stdlib and
strictly Python 3.12-compatible (runs inside ``ai-toolkit/.venv`` and ``ml-venv``).
Never eagerly imports ``torch`` at interpreter startup.
"""

from __future__ import annotations

import importlib.abc
import importlib.machinery
import os
import sys
import types
from collections.abc import Sequence
from typing import Any

_PRESERVED_MODULE_ATTRS = frozenset(
    {
        "__name__",
        "__doc__",
        "__package__",
        "__loader__",
        "__spec__",
        "__file__",
        "__cached__",
    }
)


def _is_dunder(name: str) -> bool:
    return name.startswith("__") and name.endswith("__")


class _StubMeta(type):
    """Metaclass for placeholder distributed types that supports nested attribute lookup."""

    def __getattr__(cls, name: str) -> Any:
        if _is_dunder(name):
            raise AttributeError(name)
        stub = _make_stub_class(f"{cls.__name__}.{name}")
        setattr(cls, name, stub)
        return stub


def _make_stub_class(name: str) -> type:
    """Create a real Python class so ``isinstance(...)`` returns ``False`` cleanly."""

    def _class_getitem(cls: type, _item: Any) -> type:
        return cls

    return _StubMeta(name, (), {"__class_getitem__": classmethod(_class_getitem)})


def _configure_rocm_torch(torch_mod: Any) -> bool:
    """Disable MIOpen on Windows ROCm builds to avoid EvaluateInvokers launch failures."""
    if os.environ.get("LORA_STUDIO_ROCM_DISABLE_MIOPEN", "1") == "0":
        return False
    version_mod = getattr(torch_mod, "version", None)
    if not getattr(version_mod, "hip", None):
        return False
    backends_mod = getattr(torch_mod, "backends", None)
    cudnn_mod = getattr(backends_mod, "cudnn", None) if backends_mod is not None else None
    if cudnn_mod is None:
        return False
    cudnn_mod.enabled = False
    cudnn_mod.benchmark = False
    return True


def _torch_missing_distributed_c10d() -> bool:
    """Return True when ``torch`` is imported and lacks ``torch._C._distributed_c10d``."""
    torch_mod = sys.modules.get("torch")
    if torch_mod is None:
        return False
    c_mod = getattr(torch_mod, "_C", None)
    if c_mod is None:
        return False
    return not hasattr(c_mod, "_distributed_c10d")


def _is_missing_c10d_error(exc: BaseException) -> bool:
    """Walk exception chain to detect missing ``torch._C._distributed_c10d`` errors."""
    cur: BaseException | None = exc
    for _ in range(16):
        if cur is None:
            return False
        if getattr(cur, "name", None) == "torch._C._distributed_c10d":
            return True
        if "_distributed_c10d" in str(cur):
            return True
        cur = cur.__cause__ if cur.__cause__ is not None else cur.__context__
    return False


def _stub_is_available() -> bool:
    return False


def _stub_is_initialized() -> bool:
    return False


def _stub_get_world_size(*_args: Any, **_kwargs: Any) -> int:
    return 1


def _stub_get_rank(*_args: Any, **_kwargs: Any) -> int:
    return 0


def _convert_module_to_distributed_stub(module: types.ModuleType) -> None:
    """Replace a failing ``torch.distributed.*`` module with a lazy non-distributed stub."""
    preserved = {k: module.__dict__[k] for k in _PRESERVED_MODULE_ATTRS if k in module.__dict__}
    module.__dict__.clear()
    module.__dict__.update(preserved)
    module.__dict__["__path__"] = []
    module.__dict__["_lora_studio_dist_stub"] = True
    module.__dict__["is_available"] = _stub_is_available
    module.__dict__["is_initialized"] = _stub_is_initialized
    module.__dict__["get_world_size"] = _stub_get_world_size
    module.__dict__["get_rank"] = _stub_get_rank

    def _module_getattr(name: str) -> Any:
        if _is_dunder(name):
            raise AttributeError(name)
        stub = _make_stub_class(name)
        module.__dict__[name] = stub
        return stub

    module.__dict__["__getattr__"] = _module_getattr


def _has_stubbed_ancestor(fullname: str) -> bool:
    parts = fullname.split(".")
    for idx in range(len(parts) - 1, 1, -1):
        prefix = ".".join(parts[:idx])
        parent = sys.modules.get(prefix)
        if parent is not None and getattr(parent, "_lora_studio_dist_stub", False):
            return True
    return False


class _StubDistributedLoader(importlib.abc.Loader):
    def create_module(self, spec: importlib.machinery.ModuleSpec) -> None:
        return None

    def exec_module(self, module: types.ModuleType) -> None:
        _convert_module_to_distributed_stub(module)


class _TorchPostImportLoader(importlib.abc.Loader):
    def __init__(self, real_loader: Any) -> None:
        self._real_loader = real_loader

    def create_module(self, spec: importlib.machinery.ModuleSpec) -> Any:
        if hasattr(self._real_loader, "create_module"):
            return self._real_loader.create_module(spec)
        return None

    def exec_module(self, module: types.ModuleType) -> None:
        self._real_loader.exec_module(module)
        _configure_rocm_torch(module)


class _DistributedFallbackLoader(importlib.abc.Loader):
    def __init__(self, finder: _RocmWinCompatFinder, real_loader: Any) -> None:
        self._finder = finder
        self._real_loader = real_loader

    def create_module(self, spec: importlib.machinery.ModuleSpec) -> Any:
        if hasattr(self._real_loader, "create_module"):
            return self._real_loader.create_module(spec)
        return None

    def exec_module(self, module: types.ModuleType) -> None:
        self._finder._dist_depth += 1
        try:
            self._real_loader.exec_module(module)
        except ImportError as exc:
            if self._finder._dist_depth == 1 and _is_missing_c10d_error(exc):
                _convert_module_to_distributed_stub(module)
                return
            raise
        finally:
            self._finder._dist_depth -= 1


class _RocmWinCompatFinder(importlib.abc.MetaPathFinder):
    """Meta-path hook to disable broken MIOpen and stub missing ``_distributed_c10d``."""

    def __init__(self) -> None:
        self._active: set[str] = set()
        self._dist_depth = 0

    def _find_real_spec(
        self,
        fullname: str,
        path: Sequence[str] | None,
        target: types.ModuleType | None,
    ) -> importlib.machinery.ModuleSpec | None:
        self._active.add(fullname)
        try:
            for finder in list(sys.meta_path):
                if finder is self:
                    continue
                find_spec = getattr(finder, "find_spec", None)
                if find_spec is None:
                    continue
                spec = find_spec(fullname, path, target)
                if spec is not None:
                    return spec
            return None
        finally:
            self._active.discard(fullname)

    def find_spec(
        self,
        fullname: str,
        path: Sequence[str] | None,
        target: types.ModuleType | None = None,
    ) -> importlib.machinery.ModuleSpec | None:
        if fullname == "torch" and fullname not in self._active:
            spec = self._find_real_spec(fullname, path, target)
            if spec is not None and spec.loader is not None:
                spec.loader = _TorchPostImportLoader(spec.loader)
            return spec

        if (
            fullname.startswith("torch.distributed.")
            and fullname not in self._active
            and _torch_missing_distributed_c10d()
        ):
            if _has_stubbed_ancestor(fullname):
                return importlib.machinery.ModuleSpec(
                    fullname,
                    _StubDistributedLoader(),
                    is_package=True,
                )
            spec = self._find_real_spec(fullname, path, target)
            if spec is not None and spec.loader is not None:
                spec.loader = _DistributedFallbackLoader(self, spec.loader)
            return spec

        return None


def install_rocm_win_compat_finder(*, force: bool = False) -> _RocmWinCompatFinder | None:
    """Install the Windows ROCm compatibility meta-path finder once."""
    if not force and (
        sys.platform != "win32" or os.environ.get("LORA_STUDIO_ROCM_WIN_SHIM") != "1"
    ):
        return None
    for existing in sys.meta_path:
        if isinstance(existing, _RocmWinCompatFinder):
            return existing
    finder = _RocmWinCompatFinder()
    sys.meta_path.insert(0, finder)
    return finder


install_rocm_win_compat_finder()
