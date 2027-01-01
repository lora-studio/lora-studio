from __future__ import annotations

import json
import sqlite3
import uuid

from backend.db import get_conn
from backend.system.presets.schemas import (
    PRESET_ID_RE,
    PresetScope,
    UserPreset,
    UserPresetCreate,
    UserPresetUpdate,
    UserPresetUpsert,
)
from backend.utils import utc_now_iso


def validate_preset_id(preset_id: str) -> str:
    cleaned = preset_id.strip()
    if not cleaned or ".." in cleaned or not PRESET_ID_RE.match(cleaned):
        raise ValueError(
            "Invalid preset id: must start with alphanumeric and contain only "
            "letters, digits, '.', '_', or '-' (max 64 chars)."
        )
    return cleaned


def _row_to_preset(row: sqlite3.Row) -> UserPreset:
    raw_config = str(row["config_json"] or "{}")
    try:
        parsed = json.loads(raw_config)
        config = parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        config = {}
    return UserPreset(
        id=str(row["id"]),
        scope=row["scope"],
        name=str(row["name"]),
        description=str(row["description"] or ""),
        is_builtin_override=bool(row["is_builtin_override"]),
        config=config,
        created_at=str(row["created_at"]),
        updated_at=str(row["updated_at"]),
    )


def list_presets(scope: PresetScope | None = None) -> list[UserPreset]:
    with get_conn() as conn:
        if scope is not None:
            rows = conn.execute(
                """
                SELECT scope, id, name, description, is_builtin_override, config_json,
                       created_at, updated_at
                FROM user_presets
                WHERE scope = ?
                ORDER BY created_at ASC, name ASC
                """,
                (scope,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT scope, id, name, description, is_builtin_override, config_json,
                       created_at, updated_at
                FROM user_presets
                ORDER BY scope ASC, created_at ASC, name ASC
                """
            ).fetchall()
    return [_row_to_preset(row) for row in rows]


def get_preset(scope: PresetScope, preset_id: str) -> UserPreset | None:
    safe_id = validate_preset_id(preset_id)
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT scope, id, name, description, is_builtin_override, config_json,
                   created_at, updated_at
            FROM user_presets
            WHERE scope = ? AND id = ?
            """,
            (scope, safe_id),
        ).fetchone()
    if row is None:
        return None
    return _row_to_preset(row)


def create_preset(scope: PresetScope, payload: UserPresetCreate) -> UserPreset:
    preset_id = f"custom_{uuid.uuid4().hex[:8]}"
    now = utc_now_iso()
    config_json = json.dumps(payload.config, ensure_ascii=False)
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO user_presets (
                scope, id, name, description, is_builtin_override, config_json,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, 0, ?, ?, ?)
            """,
            (scope, preset_id, payload.name, payload.description, config_json, now, now),
        )
    return UserPreset(
        id=preset_id,
        scope=scope,
        name=payload.name,
        description=payload.description,
        is_builtin_override=False,
        config=dict(payload.config),
        created_at=now,
        updated_at=now,
    )


def upsert_preset(
    scope: PresetScope,
    preset_id: str,
    payload: UserPresetUpsert,
) -> UserPreset:
    safe_id = validate_preset_id(preset_id)
    now = utc_now_iso()
    config_json = json.dumps(payload.config, ensure_ascii=False)
    with get_conn(immediate=True) as conn:
        existing = conn.execute(
            "SELECT created_at FROM user_presets WHERE scope = ? AND id = ?",
            (scope, safe_id),
        ).fetchone()
        created_at = str(existing["created_at"]) if existing is not None else now
        conn.execute(
            """
            INSERT INTO user_presets (
                scope, id, name, description, is_builtin_override, config_json,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(scope, id) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                is_builtin_override = excluded.is_builtin_override,
                config_json = excluded.config_json,
                updated_at = excluded.updated_at
            """,
            (
                scope,
                safe_id,
                payload.name,
                payload.description,
                1 if payload.is_builtin_override else 0,
                config_json,
                created_at,
                now,
            ),
        )
    return UserPreset(
        id=safe_id,
        scope=scope,
        name=payload.name,
        description=payload.description,
        is_builtin_override=payload.is_builtin_override,
        config=dict(payload.config),
        created_at=created_at,
        updated_at=now,
    )


def update_preset(
    scope: PresetScope,
    preset_id: str,
    payload: UserPresetUpdate,
) -> UserPreset | None:
    safe_id = validate_preset_id(preset_id)
    now = utc_now_iso()
    with get_conn(immediate=True) as conn:
        existing = conn.execute(
            """
            SELECT scope, id, name, description, is_builtin_override, config_json,
                   created_at, updated_at
            FROM user_presets
            WHERE scope = ? AND id = ?
            """,
            (scope, safe_id),
        ).fetchone()
        if existing is None:
            return None
        current = _row_to_preset(existing)
        next_name = payload.name if payload.name is not None else current.name
        next_description = (
            payload.description if payload.description is not None else current.description
        )
        next_config = payload.config if payload.config is not None else current.config
        conn.execute(
            """
            UPDATE user_presets
            SET name = ?, description = ?, config_json = ?, updated_at = ?
            WHERE scope = ? AND id = ?
            """,
            (
                next_name,
                next_description,
                json.dumps(next_config, ensure_ascii=False),
                now,
                scope,
                safe_id,
            ),
        )
    return UserPreset(
        id=current.id,
        scope=current.scope,
        name=next_name,
        description=next_description,
        is_builtin_override=current.is_builtin_override,
        config=dict(next_config),
        created_at=current.created_at,
        updated_at=now,
    )


def delete_preset(scope: PresetScope, preset_id: str) -> bool:
    safe_id = validate_preset_id(preset_id)
    with get_conn() as conn:
        cursor = conn.execute(
            "DELETE FROM user_presets WHERE scope = ? AND id = ?",
            (scope, safe_id),
        )
    return cursor.rowcount > 0
