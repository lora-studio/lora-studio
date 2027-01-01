from __future__ import annotations

from backend.runners.catalog.registry import get_dataset_models
from backend.runners.schemas import DatasetModelOption
from backend.system.schemas import AutotagProfilePreset, OptionCapability


def _iter_caption_models() -> list[DatasetModelOption]:
    merged: dict[str, DatasetModelOption] = {}
    for task in ("autotag", "video_caption"):
        for model_id, spec in get_dataset_models(task=task).items():
            merged.setdefault(model_id, spec)
    return list(merged.values())


def _build_quantized_vlm_cap(
    spec: DatasetModelOption,
    *,
    has_gpu: bool,
    vram_gb: float,
    supports_4bit: bool,
    four_bit_label: str = "4-bit quantization",
    recommended: bool = False,
) -> OptionCapability:
    min_4bit_vram = max(float(spec.min_vram_gb) - 0.5, 0.0)
    fp16_vram = (
        float(spec.runtime.min_vram_fp16_gb)
        if spec.runtime.min_vram_fp16_gb is not None
        else max(float(spec.min_vram_gb) * 2.5, 11.0)
    )
    effective_min = min_4bit_vram if supports_4bit else fp16_vram
    if spec.id == "qwen25vl" and not supports_4bit:
        effective_min = 20.0
    elif spec.id == "qwen25vl3b" and not supports_4bit:
        effective_min = 10.5
    elif spec.id in ("joycaption", "joycaption_beta1") and not supports_4bit:
        effective_min = 22.0

    if not has_gpu:
        return OptionCapability(
            id=spec.id,
            support="unsupported",
            reason_code="no_gpu",
            reason=(
                f"Requires an NVIDIA CUDA, AMD ROCm, or Apple Silicon GPU "
                f"with ≥{spec.min_vram_gb} GB VRAM."
            ),
        )
    if vram_gb < effective_min:
        req_msg = (
            f"Requires ≥{spec.min_vram_gb} GB VRAM (detected {vram_gb:.1f} GB)."
            if supports_4bit
            else (
                f"Requires ≥{fp16_vram:.0f} GB VRAM in 16-bit without {four_bit_label} "
                f"(detected {vram_gb:.1f} GB)."
            )
        )
        return OptionCapability(
            id=spec.id,
            support="unsupported",
            reason_code="insufficient_vram",
            reason=req_msg,
        )
    if spec.resolved_driver() == "joycaption" and supports_4bit and vram_gb < 11.0:
        return OptionCapability(
            id=spec.id,
            support="warning",
            reason_code="insufficient_vram",
            reason=f"Tight fit on {vram_gb:.1f} GB VRAM; requires 4-bit NF4 quantization.",
        )
    return OptionCapability(id=spec.id, support="supported", recommended=recommended)


def _build_autotag_models(
    *,
    has_gpu: bool,
    vram_gb: float,
    supports_bnb: bool = True,
    supports_mlx: bool = False,
) -> list[OptionCapability]:
    autotag_models: list[OptionCapability] = []
    qwen_4bit = supports_bnb or supports_mlx

    for spec in _iter_caption_models():
        driver = spec.resolved_driver()

        if spec.offline:
            # Hide non-AI heuristic fallback on capable GPUs in Smart Mode
            autotag_models.append(
                OptionCapability(
                    id=spec.id,
                    support="unsupported" if (has_gpu and vram_gb >= 3.5) else "supported",
                    reason_code="irrational" if (has_gpu and vram_gb >= 3.5) else "ok",
                    reason=(
                        "Non-AI heuristic fallback is hidden on CUDA/ROCm GPUs "
                        "(use Florence-2 for speed)."
                        if (has_gpu and vram_gb >= 3.5)
                        else None
                    ),
                    recommended=not has_gpu,
                )
            )
            continue

        if driver == "wd14" or "timm" in spec.engines:
            if not has_gpu:
                is_large = "eva02" in spec.id.lower() or "large" in spec.name.lower()
                autotag_models.append(
                    OptionCapability(
                        id=spec.id,
                        support="warning" if is_large else "supported",
                        reason_code="cpu_slow" if is_large else "ok",
                        reason=(
                            "Runs on CPU without GPU acceleration (slower than WD14 SwinV2 on CPU)."
                            if is_large
                            else "Runs smoothly on CPU (~0.3–0.6s/image) — fast Danbooru tagger."
                        ),
                    )
                )
            elif vram_gb < 3.5 and ("eva02" in spec.id.lower() or "large" in spec.name.lower()):
                autotag_models.append(
                    OptionCapability(
                        id=spec.id,
                        support="warning",
                        reason_code="insufficient_vram",
                        reason=(
                            f"Low VRAM ({vram_gb:.1f} GB); {spec.name} may offload to system RAM."
                        ),
                    )
                )
            else:
                autotag_models.append(OptionCapability(id=spec.id, support="supported"))
            continue

        if driver == "florence2":
            if not has_gpu:
                autotag_models.append(
                    OptionCapability(
                        id=spec.id,
                        support="warning",
                        reason_code="cpu_slow",
                        reason="Runs on CPU without GPU acceleration (slower than GPU).",
                    )
                )
            elif vram_gb < 3.5:
                autotag_models.append(
                    OptionCapability(
                        id=spec.id,
                        support="warning",
                        reason_code="insufficient_vram",
                        reason=(
                            f"Low VRAM ({vram_gb:.1f} GB); Florence-2 may offload to system RAM."
                        ),
                        recommended=True,
                    )
                )
            else:
                autotag_models.append(
                    OptionCapability(
                        id=spec.id,
                        support="supported",
                        recommended=(vram_gb < 5.5 if qwen_4bit else vram_gb < 10.5),
                    )
                )
            continue

        if driver == "joycaption":
            autotag_models.append(
                _build_quantized_vlm_cap(
                    spec,
                    has_gpu=has_gpu,
                    vram_gb=vram_gb,
                    supports_4bit=supports_bnb,
                    four_bit_label="4-bit bitsandbytes",
                )
            )
            continue

        has_mlx = "mlx-vlm" in spec.engines or bool(spec.runtime.mlx_hf_repo)
        can_4bit = (supports_bnb or (supports_mlx and has_mlx)) and (
            spec.runtime.supports_4bit is not False
        )
        is_rec = (spec.id == "qwen25vl3b" and (vram_gb < 7.5 if qwen_4bit else vram_gb < 20.0)) or (
            spec.id == "qwen25vl"
        )
        autotag_models.append(
            _build_quantized_vlm_cap(
                spec,
                has_gpu=has_gpu,
                vram_gb=vram_gb,
                supports_4bit=can_4bit,
                four_bit_label="4-bit quantization",
                recommended=is_rec,
            )
        )

    return autotag_models


def _build_autotag_profiles(
    *,
    has_gpu: bool,
    vram_gb: float,
    supports_bf16: bool,
    supports_bnb: bool = True,
    supports_mlx: bool = False,
) -> list[AutotagProfilePreset]:
    native_half = "bf16" if supports_bf16 else "fp16"
    supports_4bit = supports_bnb or supports_mlx
    four_bit_label = "4-bit MLX" if supports_mlx else "4-bit NF4"

    if not has_gpu:
        return [
            AutotagProfilePreset(
                tier="fast",
                label="Speed",
                description="Instant offline heuristic tags without GPU.",
                model="heuristic",
                quantization="none",
            ),
            AutotagProfilePreset(
                tier="balanced",
                label="Balanced",
                description="Offline heuristic tags (no CUDA/ROCm GPU detected).",
                model="heuristic",
                quantization="none",
            ),
            AutotagProfilePreset(
                tier="quality",
                label="Max Quality",
                description="Florence-2 vision captioning on CPU (slower, higher detail).",
                model="florence2",
                quantization="none",
            ),
        ]

    if not supports_4bit:
        if vram_gb < 10.5:
            return [
                AutotagProfilePreset(
                    tier="fast",
                    label="Speed",
                    description=f"Florence-2 ({native_half}) GPU captioning (~1.5 GB VRAM).",
                    model="florence2",
                    quantization=native_half,
                ),
                AutotagProfilePreset(
                    tier="balanced",
                    label="Balanced",
                    description=f"Florence-2 ({native_half}) GPU captioning (~1.5 GB VRAM).",
                    model="florence2",
                    quantization=native_half,
                ),
                AutotagProfilePreset(
                    tier="quality",
                    label="Max Quality",
                    description=f"Florence-2 ({native_half}) — best native 16-bit VLM under 11 GB.",
                    model="florence2",
                    quantization=native_half,
                ),
            ]
        if vram_gb < 20.0:
            return [
                AutotagProfilePreset(
                    tier="fast",
                    label="Speed",
                    description=f"Florence-2 ({native_half}) — fastest GPU captioning.",
                    model="florence2",
                    quantization=native_half,
                ),
                AutotagProfilePreset(
                    tier="balanced",
                    label="Balanced",
                    description=(
                        f"Qwen2.5-VL-3B ({native_half}) — native 16-bit photo descriptions."
                    ),
                    model="qwen25vl3b",
                    quantization=native_half,
                ),
                AutotagProfilePreset(
                    tier="quality",
                    label="Max Quality",
                    description=f"Qwen2.5-VL-3B ({native_half}) — highest quality 16-bit VLM.",
                    model="qwen25vl3b",
                    quantization=native_half,
                ),
            ]
        return [
            AutotagProfilePreset(
                tier="fast",
                label="Speed",
                description=f"Qwen2.5-VL-3B ({native_half}) — high speed & native precision.",
                model="qwen25vl3b",
                quantization=native_half,
            ),
            AutotagProfilePreset(
                tier="balanced",
                label="Balanced",
                description=f"Qwen2.5-VL-7B ({native_half}) — rich 7B native 16-bit captioning.",
                model="qwen25vl",
                quantization=native_half,
            ),
            AutotagProfilePreset(
                tier="quality",
                label="Max Quality",
                description=f"Qwen2.5-VL-7B ({native_half}) — full-precision unquantized VLM.",
                model="qwen25vl",
                quantization=native_half,
            ),
        ]

    if vram_gb < 5.5:
        return [
            AutotagProfilePreset(
                tier="fast",
                label="Speed",
                description="Florence-2 GPU captioning (~1.5 GB VRAM).",
                model="florence2",
                quantization=native_half,
            ),
            AutotagProfilePreset(
                tier="balanced",
                label="Balanced",
                description="Florence-2 GPU captioning (~1.5 GB VRAM).",
                model="florence2",
                quantization=native_half,
            ),
            AutotagProfilePreset(
                tier="quality",
                label="Max Quality",
                description="Best native VLM that fits safely on <6 GB VRAM.",
                model="florence2",
                quantization=native_half,
            ),
        ]

    if vram_gb < 7.5:
        return [
            AutotagProfilePreset(
                tier="fast",
                label="Speed",
                description="Florence-2 ultra-fast GPU captioning.",
                model="florence2",
                quantization=native_half,
            ),
            AutotagProfilePreset(
                tier="balanced",
                label="Balanced",
                description=f"Qwen2.5-VL-3B in {four_bit_label}.",
                model="qwen25vl3b",
                quantization="4bit",
            ),
            AutotagProfilePreset(
                tier="quality",
                label="Max Quality",
                description=(f"Qwen2.5-VL-3B in {four_bit_label} — highest quality for 6 GB VRAM."),
                model="qwen25vl3b",
                quantization="4bit",
            ),
        ]

    if vram_gb < 20.0:
        # 8 GB, 12 GB, 16 GB GPU rigs
        q3b_quant = native_half if vram_gb >= 10.5 else "4bit"
        return [
            AutotagProfilePreset(
                tier="fast",
                label="Speed",
                description=f"Florence-2 ({native_half}) — fastest GPU captioning.",
                model="florence2",
                quantization=native_half,
            ),
            AutotagProfilePreset(
                tier="balanced",
                label="Balanced",
                description=f"Qwen2.5-VL-3B ({q3b_quant}) — fast & rich photo descriptions.",
                model="qwen25vl3b",
                quantization=q3b_quant,
            ),
            AutotagProfilePreset(
                tier="quality",
                label="Max Quality",
                description=f"Qwen2.5-VL-7B ({four_bit_label}) — maximum detail for your GPU.",
                model="qwen25vl",
                quantization="4bit",
            ),
        ]

    # 24+ GB Studio rigs
    return [
        AutotagProfilePreset(
            tier="fast",
            label="Speed",
            description=f"Qwen2.5-VL-3B ({native_half}) — high speed & native precision.",
            model="qwen25vl3b",
            quantization=native_half,
        ),
        AutotagProfilePreset(
            tier="balanced",
            label="Balanced",
            description=f"Qwen2.5-VL-7B ({four_bit_label}) — fast 7B captioning.",
            model="qwen25vl",
            quantization="4bit",
        ),
        AutotagProfilePreset(
            tier="quality",
            label="Max Quality",
            description=f"Qwen2.5-VL-7B ({native_half}) — full-precision unquantized VLM.",
            model="qwen25vl",
            quantization=native_half,
        ),
    ]
