from __future__ import annotations

from backend.runners.catalog.registry import get_dataset_models
from backend.system.schemas import OptionCapability


def _build_autocrop_models(*, has_gpu: bool, vram_gb: float) -> list[OptionCapability]:
    caps: list[OptionCapability] = []
    cpu_reason = None if has_gpu else "Runs fast on CPU via ONNX Runtime (~40ms/image)."
    for spec in get_dataset_models(task="autocrop").values():
        driver = spec.resolved_driver()
        if spec.offline:
            caps.append(
                OptionCapability(
                    id=spec.id,
                    support="supported",
                    recommended=not (has_gpu and vram_gb >= 3.5),
                )
            )
            continue
        if driver == "yolo" or "onnxruntime" in spec.engines:
            caps.append(OptionCapability(id=spec.id, support="supported", reason=cpu_reason))
            continue

        min_vram_target = max(spec.min_vram_gb, 4) if spec.id == "florence2" else spec.min_vram_gb
        min_vram = max(float(min_vram_target) - 0.5, 0.0)
        supported = has_gpu and vram_gb >= min_vram
        caps.append(
            OptionCapability(
                id=spec.id,
                support="supported" if supported else "unsupported",
                reason_code=(
                    "ok" if supported else ("cpu_slow" if not has_gpu else "insufficient_vram")
                ),
                reason=(
                    None
                    if supported
                    else (
                        f"{spec.name} on CPU is very slow; enable Advanced Mode to force "
                        "CPU inference."
                        if not has_gpu
                        else f"Requires ≥{min_vram_target} GB VRAM (detected {vram_gb:.1f} GB)."
                    )
                ),
                recommended=supported and spec.id == "florence2",
            )
        )
    return caps


def _build_upscale_models(*, has_gpu: bool, vram_gb: float) -> list[OptionCapability]:
    caps: list[OptionCapability] = []
    for spec in get_dataset_models(task="upscale").values():
        if spec.offline:
            caps.append(
                OptionCapability(
                    id=spec.id,
                    support="unsupported" if (has_gpu and vram_gb >= 3.5) else "supported",
                    reason_code="irrational" if (has_gpu and vram_gb >= 3.5) else "ok",
                    reason=(
                        "Non-AI Lanczos is hidden on CUDA/ROCm GPUs "
                        "(enable Advanced Mode to use it)."
                        if (has_gpu and vram_gb >= 3.5)
                        else None
                    ),
                    recommended=not (has_gpu and vram_gb >= 3.5),
                )
            )
            continue

        min_vram = max(float(spec.min_vram_gb) - 0.5, 0.0)
        supported = has_gpu and vram_gb >= min_vram
        if supported:
            reason_code = "ok"
            reason = None
        elif not has_gpu:
            if spec.min_vram_gb <= 4:
                reason_code = "cpu_slow"
                reason = "AI upscaling on CPU is very slow; use Lanczos or enable Advanced Mode."
            else:
                reason_code = "no_gpu"
                reason = (
                    f"{spec.name} requires an NVIDIA CUDA or AMD ROCm GPU "
                    f"with ≥{spec.min_vram_gb} GB VRAM."
                )
        else:
            reason_code = "insufficient_vram"
            reason = (
                f"{spec.name} requires ≥{spec.min_vram_gb} GB VRAM (detected {vram_gb:.1f} GB)."
            )

        recommended = (spec.id == "realesrgan_x2" and has_gpu and 3.5 <= vram_gb < 5.5) or (
            spec.id == "ultrasharp_x4" and has_gpu and vram_gb >= 5.5
        )
        caps.append(
            OptionCapability(
                id=spec.id,
                support="supported" if supported else "unsupported",
                reason_code=reason_code,
                reason=reason,
                recommended=recommended,
            )
        )
    return caps
