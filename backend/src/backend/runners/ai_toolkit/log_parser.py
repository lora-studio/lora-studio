from __future__ import annotations

import re
from typing import Any

from backend.process_utils import clean_subprocess_line
from backend.runners.schemas import TrainingPhase

_STEP_LOSS_RE = re.compile(
    r"(?P<step>\d+)\s*/\s*(?P<total>\d+).*?loss[:=\s]+(?P<loss>[0-9]+(?:\.[0-9]+)?(?:e[+-]?\d+)?)",
    re.IGNORECASE,
)
_LR_RE = re.compile(r"lr[:=\s]+(?P<lr>[0-9]+(?:\.[0-9]+)?(?:e[+-]?\d+)?)", re.IGNORECASE)
_IT_PER_SEC_RE = re.compile(r"(?P<rate>[0-9]+(?:\.[0-9]+)?)\s*it/s", re.IGNORECASE)
_SEC_PER_IT_RE = re.compile(r"(?P<rate>[0-9]+(?:\.[0-9]+)?)\s*s/it", re.IGNORECASE)
_STEP_FROM_FILENAME_RE = re.compile(r"(?:step[_-]?|_)(?P<step>\d{2,6})", re.IGNORECASE)
_PCT_RE = re.compile(r"(?P<pct>\d{1,3})%")
_SIZE_TOKEN_PATTERN = r"\d+(?:\.\d+)?\s*[KMGT](?:i?B)?(?!\s*/\s*s\b)"
_TRANSFER_SIZE_RE = re.compile(
    rf"(?P<size>{_SIZE_TOKEN_PATTERN}(?:\s*/\s*{_SIZE_TOKEN_PATTERN})?)",
    re.IGNORECASE,
)
_TRANSFER_SPEED_RE = re.compile(r"(?P<speed>\d+(?:\.\d+)?\s*[KMGT]?i?B/s)", re.IGNORECASE)
_FETCHING_FILES_RE = re.compile(
    r"fetching\s+\d+\s+files?.*?(?P<pct>\d{1,3})%.*?(?P<done>\d+/\d+)",
    re.IGNORECASE,
)
_DOWNLOAD_FILE_RE = re.compile(
    r"(?:downloading|reconstructing|model|diffusion|transformer|unet|vae|text_encoder|"
    r"\.safetensors|\.bin|\.pt|\.json)",
    re.IGNORECASE,
)
_TQDM_BAR_RE = re.compile(
    r"^(?:(?P<label>.+?)(?::\s*|\s+))?\d{1,3}%\|[^|]*\|(?:\s*(?P<count>[^\s\[\],]+))?"
)
_ANY_BAR_RE = re.compile(r"\d{0,3}%?\|[\u2588-\u258f#=\->.\s]*\|")
_TQDM_BRACKET_RE = re.compile(
    r"\s*\[[^\]]*(?:it/s|s/it|B/s|<\d{2}:\d{2}|<\?)[^\]]*\]",
    re.IGNORECASE,
)
_DECORATIVE_WRAP_RE = re.compile(r"^[\s*=\-#~_>|•·]+|[\s*=\-#~_>|•·]+$")
_LOG_PREFIX_RE = re.compile(
    r"^(?:\[?\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?\]?\s*(?:-\s*|\|\s*)?|"
    r"\[?\d{2}:\d{2}:\d{2}\]?\s*(?:-\s*|\|\s*)?)?"
    r"(?:(?:\[(?:INFO|DEBUG)\]|(?:INFO|DEBUG)\s*[:\-])\s*)?",
    re.IGNORECASE,
)
_IGNORED_PHASE_LINE_RE = re.compile(
    r"(?:UserWarning|FutureWarning|DeprecationWarning|RuntimeWarning|SyntaxWarning|ResourceWarning):"
    r"|Traceback \(most recent call last\):"
    r"|^\s*(?:WARNING|WARN|ERROR|CRITICAL|FATAL)\b[:\s\-]"
    r"|^\s*File\s+\""
    r"|^\s*W\d{4}\s"
    r"|^\s*[a-z][a-z0-9_]*:\s*(?:true|false|null|none|-?\d+(?:\.\d+)?)\s*$",
    re.IGNORECASE,
)
_TRAILING_PATH_RE = re.compile(
    r"\s+(?:from|at|to|in)\s+['\"]?(?:[A-Za-z]:[\\/]|/|\.{1,2}[\\/]|~[\\/])\S*['\"]?.*$"
)
_CACHING_PHASE_RE = re.compile(
    r"\b(?:caching\s+(?:latents|text|embeddings|embeds|prompt)|cache_latents)\b",
    re.IGNORECASE,
)
_CREATING_LORA_RE = re.compile(r"\bcreat(?:ing|e)\s+lora\b", re.IGNORECASE)
_LOADING_MODEL_PHASE_RE = re.compile(
    r"\b(?:"
    r"loading\s+(?:model|flux|sd(?:xl|3(?:\.5)?)?|wan|qwen|z-?image|ltx|transformer|"
    r"unet|vae|text\s+encoder|clip|t5|pipeline\s+components|weights|checkpoint\s+shards|adapter)"
    r"|unloading\s+(?:text\s+encoder|vae|clip|t5|model|transformer|unet)"
    r"|offloading\s+(?:text\s+encoder|vae|model|transformer|unet)"
    r"|quantizing"
    r"|moving\s+(?:model|transformer|unet|vae|text\s+encoder)"
    r"|preparing\s+model"
    r")\b",
    re.IGNORECASE,
)
_WORD_TOKEN_RE = re.compile(r"[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*")
_SIZE_UNIT_FIX_RE = re.compile(r"^(\d+(?:\.\d+)?)\s*([KMGT])$", re.IGNORECASE)

_PRESERVED_TOKENS: dict[str, str] = {
    "flux": "FLUX",
    "flux.1": "FLUX.1",
    "flux.1-dev": "FLUX.1-dev",
    "flux.1-schnell": "FLUX.1-schnell",
    "sdxl": "SDXL",
    "sd3": "SD3",
    "sd3.5": "SD3.5",
    "sd": "SD",
    "vae": "VAE",
    "unet": "UNet",
    "lora": "LoRA",
    "clip": "CLIP",
    "t5": "T5",
    "qwen": "Qwen",
    "wan": "Wan",
    "ltx": "LTX",
    "dit": "DiT",
    "fp8": "FP8",
    "fp16": "FP16",
    "bf16": "BF16",
    "int8": "INT8",
    "nf4": "NF4",
    "cpu": "CPU",
    "gpu": "GPU",
    "vram": "VRAM",
    "ram": "RAM",
    "cuda": "CUDA",
    "rocm": "ROCm",
    "mlx": "MLX",
    "pytorch": "PyTorch",
    "llm": "LLM",
    "vlm": "VLM",
    "hf": "HF",
}
_LOWERCASE_ACRONYMS: frozenset[str] = frozenset(
    {"lora", "vae", "sdxl", "unet", "clip", "t5", "fp8", "fp16", "bf16", "int8", "nf4", "vram"}
)

_PROGRESS_LINE_PREFIXES: tuple[str, ...] = (
    "downloading bytes:",
    "reconstructing (",
    "fetching ",
    "loading checkpoint shards:",
)


def _progress_line_bucket(line: str) -> str | None:
    lower = line.lstrip().lower()
    for prefix in _PROGRESS_LINE_PREFIXES:
        if lower.startswith(prefix):
            return prefix
    return None


def format_subprocess_exit_error(rc: int, recent_logs: list[str]) -> str:
    """Turn a non-zero ai-toolkit exit code + recent logs into an actionable error message."""
    # Windows STATUS_ACCESS_VIOLATION (0xC0000005) — unsigned or signed 32-bit
    if rc in (3221225477, -1073741819):
        return (
            "ai-toolkit crashed with Windows Access Violation (0xC0000005 / code 3221225477). "
            "On 8–16 GB RAM systems this usually happens when loading or quantizing a large "
            "model (like FLUX 23.8 GB) runs out of system RAM / pagefile. Try SDXL 1.0 Base "
            "or increase Windows virtual memory (pagefile)."
        )
    # Windows STATUS_STACK_BUFFER_OVERRUN (0xC0000409)
    if rc in (3221226505, -1073740791):
        return (
            "ai-toolkit crashed with Windows native fatal error (0xC0000409). "
            "Check VRAM/RAM headroom and GPU driver compatibility."
        )
    # POSIX SIGKILL (OOM killer)
    if rc in (-9, 137):
        return (
            f"ai-toolkit was killed by the OS (exit code {rc}), typically due to running out "
            "of system RAM (OOM killer). Try a smaller model or lower VRAM/RAM preset."
        )

    # Extract last concrete Python/HF error line when present
    for line in reversed(recent_logs[-40:]):
        stripped = line.strip()
        if any(
            token in stripped
            for token in (
                "GatedRepoError:",
                "OutOfMemoryError:",
                "AcceleratorError:",
                "CUDA out of memory",
                "CUDA error: out of memory",
                "RuntimeError:",
                "ValueError:",
                "OSError:",
                "ModuleNotFoundError:",
                "ImportError:",
                "Error running job:",
            )
        ):
            return f"ai-toolkit exited with code {rc}: {stripped[:260]}"

    return f"ai-toolkit exited with code {rc}"


def parse_training_log_line(line: str) -> dict[str, Any] | None:
    """Parse ai-toolkit / tqdm progress lines into structured training telemetry."""
    match = _STEP_LOSS_RE.search(line)
    if not match:
        return None

    step = int(match.group("step"))
    total = int(match.group("total"))
    loss = float(match.group("loss"))

    lr: float | None = None
    lr_match = _LR_RE.search(line)
    if lr_match:
        lr = float(lr_match.group("lr"))

    steps_per_sec: float | None = None
    it_match = _IT_PER_SEC_RE.search(line)
    if it_match:
        steps_per_sec = round(float(it_match.group("rate")), 3)
    else:
        sit_match = _SEC_PER_IT_RE.search(line)
        if sit_match:
            sec_per_it = float(sit_match.group("rate"))
            if sec_per_it > 0:
                steps_per_sec = round(1.0 / sec_per_it, 3)

    return {
        "step": step,
        "total_steps": total,
        "loss": loss,
        "learning_rate": lr,
        "steps_per_sec": steps_per_sec,
    }


def _extract_percent(line: str) -> int | None:
    match = _PCT_RE.search(line)
    if not match:
        return None
    return max(0, min(100, int(match.group("pct"))))


def _normalize_size_token(token: str) -> str:
    compact = " ".join(token.split())
    fix_match = _SIZE_UNIT_FIX_RE.match(compact)
    if fix_match:
        return f"{fix_match.group(1)}{fix_match.group(2).upper()}B"
    return compact


def _format_transfer_suffix(line: str) -> str:
    size_match = _TRANSFER_SIZE_RE.search(line)
    size_part = ""
    if size_match:
        raw_size = size_match.group("size")
        pieces = [_normalize_size_token(part) for part in raw_size.split("/")]
        size_part = " / ".join(pieces)

    speed_match = _TRANSFER_SPEED_RE.search(line)
    speed_part = " ".join(speed_match.group("speed").split()) if speed_match else ""

    if size_part and speed_part:
        return f" ({size_part}, {speed_part})"
    if size_part:
        return f" ({size_part})"
    if speed_part:
        return f" ({speed_part})"
    return ""


def is_ignored_phase_line(line: str) -> bool:
    """Return True for warning, traceback, or bare YAML config lines."""
    return _IGNORED_PHASE_LINE_RE.search(line) is not None


def _normalize_phase_casing(text: str) -> str:
    if not text:
        return text
    alpha_chars = [ch for ch in text if ch.isalpha()]
    if len(alpha_chars) >= 4 and all(ch.isupper() for ch in alpha_chars):
        lowered = text.lower()
        restored = _WORD_TOKEN_RE.sub(
            lambda m: _PRESERVED_TOKENS.get(m.group(0).lower(), m.group(0)),
            lowered,
        )
        for idx, ch in enumerate(restored):
            if ch.isalpha():
                if ch.islower():
                    return restored[:idx] + ch.upper() + restored[idx + 1 :]
                return restored
        return restored

    def _restore_acronym(match: re.Match[str]) -> str:
        word = match.group(0)
        if word in _LOWERCASE_ACRONYMS:
            return _PRESERVED_TOKENS[word]
        return word

    result = _WORD_TOKEN_RE.sub(_restore_acronym, text)
    if result and result[0].isascii() and result[0].islower():
        return result[0].upper() + result[1:]
    return result


def _clean_phase_text(raw: str) -> str:
    text = clean_subprocess_line(raw).strip()
    text = _LOG_PREFIX_RE.sub("", text).strip()
    text = _ANY_BAR_RE.sub(" ", text)
    text = _TQDM_BRACKET_RE.sub("", text)
    text = _DECORATIVE_WRAP_RE.sub("", text)
    text = _TRAILING_PATH_RE.sub("", text)
    text = re.sub(r"\s{2,}", " ", text).rstrip(".").strip()
    text = _normalize_phase_casing(text)
    return text[:110]


def format_phase_message(line: str, fallback_label: str | None = None) -> str:
    """Convert raw subprocess banners or tqdm bars into clean UI phase status text."""
    cleaned_line = clean_subprocess_line(line).strip()
    cleaned_line = _LOG_PREFIX_RE.sub("", cleaned_line).strip()
    match = _TQDM_BAR_RE.match(cleaned_line)
    if match:
        raw_label = _clean_phase_text(match.group("label") or "")
        label = fallback_label or raw_label or "Working"
        count = (match.group("count") or "").rstrip(",").strip()
        if count and count != "?":
            return f"{label} ({count})"[:110]
        return label[:110]
    if fallback_label:
        return fallback_label[:110]
    return _clean_phase_text(cleaned_line)


def _format_tqdm_phase_message(line: str, fallback_label: str | None = None) -> str:
    """Convert raw tqdm bar lines into a clean '<Label> (<done>/<total>)' summary."""
    return format_phase_message(line, fallback_label)


def parse_training_phase_line(
    line: str,
    current_step: int = 0,
) -> tuple[TrainingPhase, str, int | None] | None:
    """Detect model download, loading, caching, sampling, and checkpoint-saving phases from logs."""
    stripped = line.strip()
    if (
        not stripped
        or stripped.startswith(('"', "{", "}", "[", "]"))
        or is_ignored_phase_line(stripped)
    ):
        return None
    lower = stripped.lower()

    # 1. Hugging Face / Xet weight downloads (most common before step 1)
    fetch_match = _FETCHING_FILES_RE.search(stripped)
    if fetch_match:
        pct = max(0, min(100, int(fetch_match.group("pct"))))
        done = fetch_match.group("done")
        return ("downloading", f"Fetching base model files ({done})", pct)

    if "reconstructing" in lower or "downloading bytes" in lower or "downloading (" in lower:
        pct = _extract_percent(stripped)
        suffix = _format_transfer_suffix(stripped)
        return ("downloading", f"Downloading base model weights{suffix}", pct)

    # 2. Caching latents / text embeddings
    if _CACHING_PHASE_RE.search(stripped):
        pct = _extract_percent(stripped)
        label = (
            "Caching text embeddings"
            if ("text" in lower or "embedding" in lower or "embed" in lower)
            else "Caching dataset latents"
        )
        return ("caching", format_phase_message(stripped, label), pct)

    # 3. Loading / quantizing base model into VRAM
    if current_step == 0 and _CREATING_LORA_RE.search(stripped):
        pct = _extract_percent(stripped)
        return ("loading_model", "Creating LoRA network", pct)

    if current_step == 0 and _LOADING_MODEL_PHASE_RE.search(stripped):
        pct = _extract_percent(stripped)
        return ("loading_model", format_phase_message(stripped), pct)

    # Fallback: HF shard/file tqdm download lines (e.g. "model-00001.safetensors: 42%|...")
    if current_step == 0 and "%" in stripped and _DOWNLOAD_FILE_RE.search(stripped):
        has_size_or_bar = "|" in stripped or _TRANSFER_SIZE_RE.search(stripped) is not None
        if has_size_or_bar:
            pct = _extract_percent(stripped)
            suffix = _format_transfer_suffix(stripped)
            return ("downloading", f"Downloading base model weights{suffix}", pct)

    # 4. Baseline or mid-training sampling & checkpoint saving
    if (
        "generating baseline samples" in lower
        or "generating images" in lower
        or "generating sample" in lower
    ):
        pct = _extract_percent(stripped)
        return (
            "sampling",
            format_phase_message(stripped, "Generating validation samples"),
            pct,
        )

    if (
        current_step > 0
        and "saving" in lower
        and any(token in lower for token in ("checkpoint", "lora", "safetensors", "model"))
    ):
        return ("saving", "Saving LoRA checkpoint...", None)

    return None
