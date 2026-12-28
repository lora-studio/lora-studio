"""NVIDIA GPU detection and telemetry via NVML (pynvml)."""

from __future__ import annotations

import contextlib
import threading
import warnings

import psutil

from backend.system.schemas import GpuInfo

_NVML_LOCK = threading.Lock()


def _decode_str(value: bytes | str) -> str:
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return str(value)


def infer_nvidia_architecture(compute_capability: str | None) -> str | None:
    """Infer NVIDIA GPU microarchitecture name from CUDA compute capability (e.g. '8.6')."""
    if not compute_capability:
        return None
    parts = compute_capability.strip().split(".")
    if len(parts) < 2:
        return None
    try:
        major = int(parts[0])
        minor = int(parts[1])
    except ValueError:
        return None
    if major == 5:
        return "maxwell"
    if major == 6:
        return "pascal"
    if major == 7:
        if minor in (0, 2):
            return "volta"
        if minor == 5:
            return "turing"
        return None
    if major == 8:
        if minor in (0, 6, 7):
            return "ampere"
        if minor == 9:
            return "ada"
        return None
    if major == 9:
        return "hopper"
    if major >= 10:
        return "blackwell"
    return None


def collect_nvidia_gpus() -> tuple[list[GpuInfo], str | None]:
    """Query NVIDIA GPUs via NVML with unified-memory fallback for DGX Spark / GB10."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", FutureWarning)
            import pynvml
    except Exception as exc:
        return [], f"NVML library unavailable: {exc}"

    gpus: list[GpuInfo] = []
    with _NVML_LOCK:
        initialized = False
        try:
            pynvml.nvmlInit()
            initialized = True

            driver_version: str | None = None
            cuda_version: str | None = None
            try:
                driver_version = _decode_str(pynvml.nvmlSystemGetDriverVersion())
            except Exception:
                driver_version = None

            try:
                raw_cuda = pynvml.nvmlSystemGetCudaDriverVersion_v2()
                cuda_major = raw_cuda // 1000
                cuda_minor = (raw_cuda % 1000) // 10
                cuda_version = f"{cuda_major}.{cuda_minor}"
            except Exception:
                cuda_version = None

            count = int(pynvml.nvmlDeviceGetCount())
            for idx in range(count):
                handle = pynvml.nvmlDeviceGetHandleByIndex(idx)
                name = _decode_str(pynvml.nvmlDeviceGetName(handle))
                try:
                    mem = pynvml.nvmlDeviceGetMemoryInfo(handle)
                    vram_total_mb = int(mem.total // (1024 * 1024))
                    vram_used_mb = int(mem.used // (1024 * 1024))
                    vram_free_mb = int(mem.free // (1024 * 1024))
                except Exception:
                    # Unified-memory NVIDIA GPUs (e.g. DGX Spark GB10) raise NotSupported in NVML
                    vm = psutil.virtual_memory()
                    vram_total_mb = int(vm.total // (1024 * 1024))
                    vram_free_mb = int(vm.available // (1024 * 1024))
                    vram_used_mb = max(0, vram_total_mb - vram_free_mb)

                util_pct: int | None = None
                try:
                    util = pynvml.nvmlDeviceGetUtilizationRates(handle)
                    util_pct = int(util.gpu)
                except Exception:
                    util_pct = None

                temp_c: int | None = None
                try:
                    temp_c = int(
                        pynvml.nvmlDeviceGetTemperature(handle, pynvml.NVML_TEMPERATURE_GPU)
                    )
                except Exception:
                    temp_c = None

                power_watts: float | None = None
                try:
                    power_mw = pynvml.nvmlDeviceGetPowerUsage(handle)
                    power_watts = round(power_mw / 1000.0, 1)
                except Exception:
                    power_watts = None

                cc_str: str | None = None
                supports_bf16 = False
                supports_fp8 = False
                try:
                    cc_major, cc_minor = pynvml.nvmlDeviceGetCudaComputeCapability(handle)
                    cc_str = f"{cc_major}.{cc_minor}"
                    # Ampere (8.0+) supports bf16; Ada/Hopper (8.9+) supports fp8
                    supports_bf16 = cc_major >= 8
                    supports_fp8 = (cc_major > 8) or (cc_major == 8 and cc_minor >= 9)
                except Exception:
                    cc_str = None

                gpus.append(
                    GpuInfo(
                        index=idx,
                        vendor="nvidia",
                        name=name,
                        vram_total_mb=vram_total_mb,
                        vram_used_mb=vram_used_mb,
                        vram_free_mb=vram_free_mb,
                        utilization_pct=util_pct,
                        temperature_c=temp_c,
                        power_watts=power_watts,
                        compute_capability=cc_str,
                        architecture=infer_nvidia_architecture(cc_str),
                        supports_bf16=supports_bf16,
                        supports_fp8=supports_fp8,
                        driver_version=driver_version,
                        cuda_version=cuda_version,
                    )
                )
        except Exception as exc:
            return [], f"Unable to query NVIDIA GPU via NVML: {exc}"
        finally:
            if initialized:
                with contextlib.suppress(Exception):
                    pynvml.nvmlShutdown()

    return gpus, None


__all__ = [
    "collect_nvidia_gpus",
    "infer_nvidia_architecture",
]
