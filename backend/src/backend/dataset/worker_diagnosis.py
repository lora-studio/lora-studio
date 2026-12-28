"""Failure classification for Dataset Studio subprocess workers."""

from __future__ import annotations

from pydantic import BaseModel

from backend.runners.diagnostics.failure_patterns import (
    _CUDA_TOKENS,
    _DATASET_TOKENS,
    _DEP_TOKENS,
    _DISK_TOKENS,
    _HF_AUTH_TOKENS,
    _NET_TOKENS,
    _OOM_TOKENS,
    _RAM_TOKENS,
    _RATE_LIMIT_TOKENS,
    _ROCM_TOKENS,
)


def _sanitize_line(text: str) -> str:
    from backend.system.diagnostics.sanitizer import sanitize_diagnostic_text

    return sanitize_diagnostic_text(text)


_DATASET_DEP_TOKENS = (
    "in ml-venv",
    "in the backend python environment",
    "requires onnxruntime",
    "requires spandrel",
    "requires mlx-vlm",
    "requires torch",
    "requires transformers",
)


class DatasetWorkerDiagnosis(BaseModel):
    code: str
    title: str
    summary: str
    matched_line: str | None = None


def _find_matching_line(lines: list[str], patterns: tuple[str, ...]) -> str | None:
    for line in reversed(lines):
        lower = line.lower()
        if any(pat in lower for pat in patterns):
            return _sanitize_line(line)[:240]
    return None


def diagnose_dataset_worker_failure(
    task: str,
    model: str,
    error_message: str | None,
    stderr_lines: list[str] | None = None,
) -> DatasetWorkerDiagnosis | None:
    """Classify a failed Dataset Studio worker run into a canonical diagnosis code."""
    combined_lines = list((stderr_lines or [])[-150:])
    if error_message:
        combined_lines.append(error_message)
    haystack = "\n".join(combined_lines).lower()
    if not haystack.strip():
        return None

    task_label = task.replace("_", " ")

    if "interrupted because the backend restarted" in haystack:
        return DatasetWorkerDiagnosis(
            code="interrupted",
            title=f"{task_label.title()} interrupted by app restart",
            summary="The backend closed or restarted while this worker was running.",
            matched_line=_sanitize_line(combined_lines[-1])[:240],
        )

    if any(tok in haystack for tok in _HF_AUTH_TOKENS):
        return DatasetWorkerDiagnosis(
            code="hf_gated_repo",
            title="Hugging Face authentication required",
            summary=f"Downloading '{model}' for {task_label} failed due to HF access restrictions.",
            matched_line=_find_matching_line(combined_lines, _HF_AUTH_TOKENS),
        )

    if any(tok in haystack for tok in _RATE_LIMIT_TOKENS):
        return DatasetWorkerDiagnosis(
            code="hf_rate_limit",
            title="Hugging Face Hub rate limit reached (HTTP 429)",
            summary=f"Too many requests while fetching '{model}' for {task_label}.",
            matched_line=_find_matching_line(combined_lines, _RATE_LIMIT_TOKENS),
        )

    if any(tok in haystack for tok in _OOM_TOKENS):
        return DatasetWorkerDiagnosis(
            code="cuda_oom",
            title="GPU ran out of VRAM (Out of Memory)",
            summary=f"'{model}' ({task_label}) exceeded available GPU memory.",
            matched_line=_find_matching_line(combined_lines, _OOM_TOKENS),
        )

    if any(tok in haystack for tok in _RAM_TOKENS):
        return DatasetWorkerDiagnosis(
            code="system_ram_oom",
            title="System RAM or pagefile exhausted",
            summary=f"'{model}' ({task_label}) ran out of host memory.",
            matched_line=_find_matching_line(combined_lines, _RAM_TOKENS),
        )

    if any(tok in haystack for tok in _DISK_TOKENS):
        return DatasetWorkerDiagnosis(
            code="disk_full",
            title="Disk ran out of free space",
            summary=(
                f"Downloading or writing outputs for '{model}' ({task_label}) ran out of space."
            ),
            matched_line=_find_matching_line(combined_lines, _DISK_TOKENS),
        )

    if any(tok in haystack for tok in _ROCM_TOKENS):
        return DatasetWorkerDiagnosis(
            code="missing_cuda",
            title="ROCm / AMD GPU driver unavailable",
            summary=(
                "PyTorch could not initialize AMD ROCm/HIP. Native Windows ROCm is unsupported; "
                "use WSL2 or native Linux."
            ),
            matched_line=_find_matching_line(combined_lines, _ROCM_TOKENS),
        )

    if any(tok in haystack for tok in _CUDA_TOKENS):
        return DatasetWorkerDiagnosis(
            code="missing_cuda",
            title="CUDA / NVIDIA driver unavailable",
            summary=f"PyTorch could not initialize CUDA for '{model}' ({task_label}).",
            matched_line=_find_matching_line(combined_lines, _CUDA_TOKENS),
        )

    if any(tok in haystack for tok in _DEP_TOKENS) or any(
        tok in haystack for tok in _DATASET_DEP_TOKENS
    ):
        return DatasetWorkerDiagnosis(
            code="missing_dependency",
            title="Missing Python dependency in ML runtime",
            summary=f"'{model}' ({task_label}) requires a package missing from ml-venv.",
            matched_line=_find_matching_line(combined_lines, (*_DEP_TOKENS, *_DATASET_DEP_TOKENS)),
        )

    if any(tok in haystack for tok in _NET_TOKENS):
        return DatasetWorkerDiagnosis(
            code="network_error",
            title="Network error while fetching model files",
            summary=f"Downloading '{model}' for {task_label} was interrupted by a network error.",
            matched_line=_find_matching_line(combined_lines, _NET_TOKENS),
        )

    if any(tok in haystack for tok in _DATASET_TOKENS):
        return DatasetWorkerDiagnosis(
            code="dataset_error",
            title="Dataset image could not be read",
            summary=f"One or more images were missing or unreadable during {task_label}.",
            matched_line=_find_matching_line(combined_lines, _DATASET_TOKENS),
        )

    summary = (
        _sanitize_line(error_message)[:240]
        if error_message
        else f"The {task_label} worker exited unexpectedly."
    )
    return DatasetWorkerDiagnosis(
        code="unknown",
        title=f"{task_label.title()} worker failed",
        summary=summary,
        matched_line=_find_matching_line(
            combined_lines,
            ("runtimeerror:", "valueerror:", "oserror:", "traceback"),
        ),
    )


__all__ = ["DatasetWorkerDiagnosis", "diagnose_dataset_worker_failure"]
