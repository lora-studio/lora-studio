"""Pure helpers for separating project trigger words from stored captions."""

from __future__ import annotations

import re

from backend.dataset.media.analysis import collapse_repeated_commas

TRIGGER_PLACEHOLDER = "[trigger]"
_TRIGGER_PLACEHOLDER_RE = re.compile(r"\[trigger\]", re.IGNORECASE)


def has_trigger_placeholder(caption: str) -> bool:
    """Return True when caption contains an inline `[trigger]` placeholder."""
    return _TRIGGER_PLACEHOLDER_RE.search(caption) is not None


def has_leading_trigger_segment(caption: str, trigger_word: str) -> bool:
    """Return True when caption begins with trigger_word as a complete leading segment."""
    cap = caption.strip()
    tw = trigger_word.strip()
    if not cap or not tw:
        return False
    return re.match(rf"^{re.escape(tw)}(?:\s*,|$)", cap, re.IGNORECASE) is not None


def has_trailing_trigger_segment(caption: str, trigger_word: str) -> bool:
    """Return True when caption ends with trigger_word as a complete trailing segment."""
    cap = caption.strip()
    tw = trigger_word.strip()
    if not cap or not tw:
        return False
    return re.search(rf"(?:^|,\s*){re.escape(tw)}$", cap, re.IGNORECASE) is not None


def strip_leading_trigger_segment(caption: str, trigger_word: str) -> str:
    """Strip an exact leading `<trigger_word>, <rest>` prefix while preserving `<rest>`.

    Never alters mid-sentence occurrences, never wipes trigger-only captions,
    and never matches words that merely start with the trigger string (e.g. "me" in "Medium").
    """
    cap = caption.strip()
    tw = trigger_word.strip()
    if not cap or not tw:
        return caption
    match = re.match(rf"^{re.escape(tw)}\s*,\s*(.+)$", cap, re.IGNORECASE | re.DOTALL)
    if match is None:
        return caption
    return match.group(1).strip()


def _cleanup_after_placeholder_removal(text: str) -> str:
    cleaned = collapse_repeated_commas(text)
    cleaned = re.sub(r"\s+([,.;!?])", r"\1", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned)
    return cleaned.strip(" ,;:-")


def compose_caption(
    caption: str,
    trigger_word: str,
    *,
    include_trigger: bool = True,
    separator: str = ", ",
) -> str:
    """Compose the effective training/export caption from a stored caption and trigger word."""
    cap = caption.strip()
    tw = trigger_word.strip()

    if has_trigger_placeholder(cap):
        if include_trigger and tw:
            replaced = _TRIGGER_PLACEHOLDER_RE.sub(lambda _: tw, cap)
            return re.sub(r"\s{2,}", " ", replaced).strip()
        removed = _TRIGGER_PLACEHOLDER_RE.sub("", cap)
        return _cleanup_after_placeholder_removal(removed)

    if not include_trigger or not tw:
        return cap
    if not cap:
        return tw
    if has_leading_trigger_segment(cap, tw) or has_trailing_trigger_segment(cap, tw):
        return cap
    return f"{tw}{separator}{cap}"


def compose_prompt(prompt: str, trigger_word: str) -> str:
    """Compose a sample/validation prompt with trigger_word using word-boundary detection."""
    p = prompt.strip()
    tw = trigger_word.strip()
    if not p or not tw:
        return p
    if has_trigger_placeholder(p):
        return compose_caption(p, tw, include_trigger=True)
    if has_leading_trigger_segment(p, tw) or has_trailing_trigger_segment(p, tw):
        return p
    pre = r"(?<![a-zA-Z0-9])" if tw[0].isalnum() else ""
    suf = r"(?![a-zA-Z0-9])" if tw[-1].isalnum() else ""
    if re.search(rf"{pre}{re.escape(tw)}{suf}", p, re.IGNORECASE):
        return p
    return f"{tw}, {p}"


__all__ = [
    "TRIGGER_PLACEHOLDER",
    "compose_caption",
    "compose_prompt",
    "has_leading_trigger_segment",
    "has_trailing_trigger_segment",
    "has_trigger_placeholder",
    "strip_leading_trigger_segment",
]
