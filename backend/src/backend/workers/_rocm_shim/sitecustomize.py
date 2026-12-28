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

_C10D_DEPENDENT_PREFIXES: tuple[str, ...] = (
    "torch.distributed.distributed_c10d",
    "torch.distributed._functional_collectives",
    "torch.distributed._functional_collectives_impl",
    "torch.distributed.c10d_logger",
    "torch.distributed.device_mesh",
    "torch.distributed.tensor",
    "torch.distributed._tensor",
    "torch.distributed.fsdp",
    "torch.distributed._composable",
    "torch.distributed.pipelining",
    "torch.distributed.checkpoint",
    "torch.distributed.algorithms",
    "torch.distributed.rpc",
    "torch.distributed.autograd",
    "torch.distributed.optim",
    "torch.distributed.elastic",
    "torch.distributed.nn",
    "torch.distributed.collective_utils",
)

_MISSING_C10D_ERROR_TOKENS: tuple[str, ...] = (
    "_distributed_c10d",
    "_c10d_functional",
    "c10d::",
    "'c10d'",
    "_c10d_init",
    "_distributed_rpc",
    "_distributed_autograd",
)

_UNAVAILABLE_OPS_NAMESPACES: tuple[str, ...] = (
    "_c10d_functional",
    "c10d_functional",
    "c10d",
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
    """Create a real Python class so ``isinstance(...)`` and decorators work cleanly."""

    def _class_getitem(cls: type, _item: Any) -> type:
        return cls

    def _new(cls: type, *args: Any, **kwargs: Any) -> Any:
        if (
            cls.__bases__ == (object,)
            and len(args) == 1
            and not kwargs
            and isinstance(args[0], types.FunctionType)
        ):
            return args[0]
        return object.__new__(cls)

    def _init(self: Any, *_args: Any, **_kwargs: Any) -> None:
        return None

    def _call(self: Any, *args: Any, **kwargs: Any) -> Any:
        if len(args) == 1 and not kwargs and callable(args[0]):
            return args[0]
        return self

    return _StubMeta(
        name,
        (),
        {
            "__class_getitem__": classmethod(_class_getitem),
            "__new__": _new,
            "__init__": _init,
            "__call__": _call,
        },
    )


class _UnavailableOpOverload:
    """Hashable placeholder for missing C++ ``torch.ops`` distributed overloads."""

    def __init__(self, qualname: str) -> None:
        self._qualname = qualname

    def __getattr__(self, name: str) -> _UnavailableOpOverload:
        if _is_dunder(name):
            raise AttributeError(name)
        nested = _UnavailableOpOverload(f"{self._qualname}.{name}")
        self.__dict__[name] = nested
        return nested

    def __call__(self, *_args: Any, **_kwargs: Any) -> Any:
        raise RuntimeError(
            f"PyTorch was built without torch.distributed ({self._qualname} is unavailable)."
        )

    def __hash__(self) -> int:
        return hash(self._qualname)

    def __eq__(self, other: object) -> bool:
        return isinstance(other, _UnavailableOpOverload) and self._qualname == other._qualname

    def __repr__(self) -> str:
        return f"<UnavailableOp {self._qualname}>"


class _UnavailableOpNamespace:
    """Placeholder ``torch.ops`` namespace for missing distributed C++ ops."""

    def __init__(self, name: str) -> None:
        self._name = name

    def __getattr__(self, name: str) -> _UnavailableOpOverload:
        if _is_dunder(name):
            raise AttributeError(name)
        overload = _UnavailableOpOverload(f"{self._name}.{name}")
        self.__dict__[name] = overload
        return overload

    def __repr__(self) -> str:
        return f"<UnavailableOpNamespace {self._name}>"


def _install_unavailable_c10d_ops(torch_mod: Any) -> bool:
    """Install placeholder distributed op namespaces when ``_distributed_c10d`` is absent."""
    torch_c = getattr(torch_mod, "_C", None)
    if torch_c is None or hasattr(torch_c, "_distributed_c10d"):
        return False
    ops = getattr(torch_mod, "ops", None)
    if ops is None or not hasattr(ops, "__dict__"):
        return False
    for ns_name in _UNAVAILABLE_OPS_NAMESPACES:
        ops.__dict__[ns_name] = _UnavailableOpNamespace(ns_name)
    return True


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


def _is_c10d_dependent_module(fullname: str) -> bool:
    """Return True when ``fullname`` is in a known c10d-dependent distributed subtree."""
    for prefix in _C10D_DEPENDENT_PREFIXES:
        if fullname == prefix or fullname.startswith(prefix + "."):
            return True
    return False


def _is_missing_c10d_error(exc: BaseException) -> bool:
    """Walk exception chain to detect missing ``torch._C._distributed_c10d`` / op errors."""
    cur: BaseException | None = exc
    for _ in range(16):
        if cur is None:
            return False
        err_name = getattr(cur, "name", None)
        if isinstance(err_name, str) and any(
            token in err_name for token in _MISSING_C10D_ERROR_TOKENS
        ):
            return True
        msg = str(cur)
        if any(token in msg for token in _MISSING_C10D_ERROR_TOKENS):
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
        _install_unavailable_c10d_ops(module)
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
        except Exception as exc:
            if (
                self._finder._dist_depth == 1
                and isinstance(exc, (ImportError, AttributeError, RuntimeError))
                and _is_missing_c10d_error(exc)
            ):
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
            if _is_c10d_dependent_module(fullname) or _has_stubbed_ancestor(fullname):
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
