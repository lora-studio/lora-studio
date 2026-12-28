"""Shared low-level utility helpers used across backend domains."""

from __future__ import annotations

import contextlib
import json
import os
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any


def utc_now_iso() -> str:
    """Return the current UTC timestamp formatted as an ISO-8601 string."""
    return datetime.now(UTC).isoformat()


@contextmanager
def atomic_write_path(path: Path) -> Iterator[Path]:
    """Yield a sibling temp path and atomically replace ``path`` on clean exit."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.parent / f".{path.name}.{uuid.uuid4().hex[:8]}.tmp"
    try:
        yield tmp_path
        os.replace(tmp_path, path)
    except BaseException:
        with contextlib.suppress(OSError):
            tmp_path.unlink(missing_ok=True)
        raise


def atomic_write_text(path: Path, content: str, *, encoding: str = "utf-8") -> None:
    """Write ``content`` to a sibling temp file and atomically replace ``path``."""
    with atomic_write_path(path) as tmp_path:
        tmp_path.write_text(content, encoding=encoding)


def atomic_write_json(
    path: Path,
    payload: Any,
    *,
    indent: int = 2,
    ensure_ascii: bool = False,
    trailing_newline: bool = True,
) -> None:
    """Serialize ``payload`` as JSON and atomically replace ``path``."""
    serialized = json.dumps(payload, indent=indent, ensure_ascii=ensure_ascii)
    if trailing_newline:
        serialized += "\n"
    atomic_write_text(path, serialized)


__all__ = [
    "atomic_write_json",
    "atomic_write_path",
    "atomic_write_text",
    "utc_now_iso",
]
