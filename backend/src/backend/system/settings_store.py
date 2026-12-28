"""Shared SQLite persistence helpers for the ``app_settings`` key-value table."""

from __future__ import annotations

import sqlite3

from backend import db as _db
from backend.utils import utc_now_iso

_UPSERT_SQL = """
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
"""


def read_setting(key: str, *, conn: sqlite3.Connection | None = None) -> str | None:
    """Read a single setting value from ``app_settings``, or None if absent."""
    if conn is not None:
        row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
    else:
        with _db.get_conn() as owned_conn:
            row = owned_conn.execute(
                "SELECT value FROM app_settings WHERE key = ?", (key,)
            ).fetchone()
    if row is None or row[0] is None:
        return None
    return str(row[0])


def read_all_settings(*, conn: sqlite3.Connection | None = None) -> dict[str, str]:
    """Read all key/value rows from ``app_settings``."""
    if conn is not None:
        rows = conn.execute("SELECT key, value FROM app_settings").fetchall()
    else:
        with _db.get_conn() as owned_conn:
            rows = owned_conn.execute("SELECT key, value FROM app_settings").fetchall()
    return {str(row[0]): str(row[1]) for row in rows}


def upsert_setting(
    key: str,
    value: str,
    *,
    conn: sqlite3.Connection | None = None,
    updated_at: str | None = None,
) -> None:
    """Insert or update a key in ``app_settings``, optionally inside an existing transaction."""
    ts = updated_at or utc_now_iso()
    if conn is not None:
        conn.execute(_UPSERT_SQL, (key, value, ts))
        return
    with _db.get_conn() as owned_conn:
        owned_conn.execute(_UPSERT_SQL, (key, value, ts))


def delete_setting(key: str, *, conn: sqlite3.Connection | None = None) -> None:
    """Delete a key from ``app_settings``, optionally inside an existing transaction."""
    if conn is not None:
        conn.execute("DELETE FROM app_settings WHERE key = ?", (key,))
        return
    with _db.get_conn() as owned_conn:
        owned_conn.execute("DELETE FROM app_settings WHERE key = ?", (key,))


__all__ = [
    "delete_setting",
    "read_all_settings",
    "read_setting",
    "upsert_setting",
]
