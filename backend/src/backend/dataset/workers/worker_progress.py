"""Progress and tqdm output parsing helpers for dataset subprocess workers."""

from __future__ import annotations

import re

from backend.process_utils import clean_subprocess_line

_TQDM_LINE_RE = re.compile(
    r"^(?P<label>.+?)(?::\s*|\s+)(?P<pct>\d{1,3})%\|[^|]*\|\s*(?P<count>[^\s\[]+)"
    r"(?:\s*\[(?P<elapsed>[^<\]]+)(?:<(?P<eta>[^,\]]+))?(?:,\s*(?P<rate>[^\]]+))?\])?"
)
_BAR_FALLBACK_RE = re.compile(r"\|[\u2588-\u258f#=\-\s]*\|")
_DECORATIVE_WRAP_RE = re.compile(r"^[\s*=\-#~_>|•·]+|[\s*=\-#~_>|•·]+$")
_PROGRESS_KEYWORDS = (
    "Loading checkpoint shards",
    "Fetching",
    "Downloading",
    "model-",
    "%|",
)


def _normalize_label(text: str) -> str:
    cleaned = _DECORATIVE_WRAP_RE.sub("", text)
    cleaned = " ".join(cleaned.split())
    alpha_chars = [ch for ch in cleaned if ch.isalpha()]
    if len(alpha_chars) >= 4 and all(ch.isupper() for ch in alpha_chars):
        lowered = cleaned.lower()
        return lowered[0].upper() + lowered[1:]
    return cleaned


def format_tqdm_status(raw: str) -> str:
    """Turn raw tqdm stderr progress lines into clean UI text without ASCII/block bars."""
    text = clean_subprocess_line(raw).strip()
    match = _TQDM_LINE_RE.match(text)
    if not match:
        cleaned = _BAR_FALLBACK_RE.sub(" ", text)
        return _normalize_label(cleaned)[:140]

    label = _normalize_label(match.group("label"))
    pct = match.group("pct")
    count = match.group("count").strip()
    eta = (match.group("eta") or "").strip()

    meta: list[str] = []
    if count:
        meta.append(count)
    if eta and eta != "?":
        meta.append(f"ETA {eta}")
    suffix = f" ({' · '.join(meta)})" if meta else ""
    return f"{label}: {pct}%{suffix}"[:140]
