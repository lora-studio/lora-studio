from __future__ import annotations

from backend.runners.catalog.registry import get_dataset_models
from backend.system.schemas import (
    AutocropProfilePreset,
    OptionCapability,
    UpscaleProfilePreset,
)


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


def _build_autocrop_profiles(*, has_gpu: bool, vram_gb: float) -> list[AutocropProfilePreset]:
    if not has_gpu or vram_gb < 3.5:
        return [
            AutocropProfilePreset(
                tier="fast",
                label="Speed",
                description="Fast offline saliency framing.",
                model="heuristic",
            ),
            AutocropProfilePreset(
                tier="balanced",
                label="Balanced",
                description="Fast offline saliency framing.",
                model="heuristic",
            ),
            AutocropProfilePreset(
                tier="quality",
                label="Max Quality",
                description="Offline saliency framing (CUDA/ROCm GPU required for Florence-2).",
                model="heuristic",
            ),
        ]

    return [
        AutocropProfilePreset(
            tier="fast",
            label="Speed",
            description="Instant local saliency framing.",
            model="heuristic",
        ),
        AutocropProfilePreset(
            tier="balanced",
            label="Balanced",
            description="Florence-2 AI subject grounding.",
            model="florence2",
        ),
        AutocropProfilePreset(
            tier="quality",
            label="Max Quality",
            description="Florence-2 AI subject grounding with semantic detection.",
            model="florence2",
        ),
    ]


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


def _build_upscale_profiles(*, has_gpu: bool, vram_gb: float) -> list[UpscaleProfilePreset]:
    if not has_gpu or vram_gb < 3.5:
        return [
            UpscaleProfilePreset(
                tier="fast",
                label="Speed",
                description="Fast Lanczos 2× sharpen (offline CPU).",
                model="lanczos",
                scale=2,
            ),
            UpscaleProfilePreset(
                tier="balanced",
                label="Balanced",
                description="Lanczos 2× sharpen (offline CPU).",
                model="lanczos",
                scale=2,
            ),
            UpscaleProfilePreset(
                tier="quality",
                label="Max Quality",
                description="Lanczos 4× sharpen (CUDA/ROCm GPU needed for AI upscalers).",
                model="lanczos",
                scale=4,
            ),
        ]

    if vram_gb < 5.5:
        return [
            UpscaleProfilePreset(
                tier="fast",
                label="Speed",
                description="Real-ESRGAN 2× GPU restoration.",
                model="realesrgan_x2",
                scale=2,
            ),
            UpscaleProfilePreset(
                tier="balanced",
                label="Balanced",
                description="Real-ESRGAN 2× GPU restoration.",
                model="realesrgan_x2",
                scale=2,
            ),
            UpscaleProfilePreset(
                tier="quality",
                label="Max Quality",
                description="Real-ESRGAN 2× (best fit for 4 GB VRAM).",
                model="realesrgan_x2",
                scale=2,
            ),
        ]

    return [
        UpscaleProfilePreset(
            tier="fast",
            label="Speed",
            description="Real-ESRGAN 2× — quick natural photo upscale.",
            model="realesrgan_x2",
            scale=2,
        ),
        UpscaleProfilePreset(
            tier="balanced",
            label="Balanced",
            description="Real-ESRGAN 4× downsampled to 2× — clean edges & detail.",
            model="realesrgan_x4",
            scale=2,
        ),
        UpscaleProfilePreset(
            tier="quality",
            label="Max Quality",
            description="4x-UltraSharp 4× — maximum texture & micro-detail.",
            model="ultrasharp_x4",
            scale=4,
        ),
    ]
