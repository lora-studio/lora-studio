from __future__ import annotations

import logging
import re
import sqlite3

from backend.db import get_conn
from backend.utils import utc_now_iso

logger = logging.getLogger(__name__)

_HF_REPO_PART_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$")

_AUTOTAG_HF_REPOS: dict[str, str] = {
    "florence2": "microsoft/Florence-2-base",
    "qwen25vl3b": "Qwen/Qwen2.5-VL-3B-Instruct",
    "qwen25vl": "Qwen/Qwen2.5-VL-7B-Instruct",
    "joycaption": "fancyfeast/llama-joycaption-alpha-two-hf-llava",
    "joycaption_beta1": "fancyfeast/llama-joycaption-beta-one-hf-llava",
    "wd14_swinv2": "SmilingWolf/wd-swinv2-tagger-v3",
    "wd14_eva02": "SmilingWolf/wd-eva02-large-tagger-v3",
}


def is_valid_hf_repo_id(value: str | None) -> bool:
    """Return True if value looks like a canonical Hugging Face 'org/repo' identifier."""
    if not value:
        return False
    cleaned = value.strip()
    if not cleaned or "\\" in cleaned or ":" in cleaned or ".." in cleaned:
        return False
    parts = cleaned.split("/")
    if len(parts) != 2:
        return False
    return all(bool(_HF_REPO_PART_RE.match(part)) for part in parts)


def touch_model_usage(repo_id: str | None, context: str) -> None:
    """Record or update last-used metadata for a Hugging Face repository ID."""
    if not is_valid_hf_repo_id(repo_id):
        return
    assert repo_id is not None
    cleaned = repo_id.strip()
    now = utc_now_iso()
    try:
        with get_conn() as conn:
            existing = conn.execute(
                "SELECT repo_id FROM model_usage WHERE LOWER(repo_id) = LOWER(?)",
                (cleaned,),
            ).fetchone()
            if existing is not None:
                conn.execute(
                    """
                    UPDATE model_usage
                    SET last_used_at = ?, use_count = use_count + 1, last_context = ?
                    WHERE repo_id = ?
                    """,
                    (now, context, str(existing["repo_id"])),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO model_usage (repo_id, last_used_at, use_count, last_context)
                    VALUES (?, ?, 1, ?)
                    """,
                    (cleaned, now, context),
                )
    except (sqlite3.Error, OSError) as exc:
        logger.warning("Failed to record model usage for %s: %s", cleaned, exc)
        return


def resolve_worker_hf_repo(kind: str, model_name: str) -> str | None:
    """Map a dataset worker model key to its Hugging Face repository ID, if any."""
    key = (model_name or "").strip()
    if not key:
        return None
    from backend.runners.catalog.registry import get_dataset_models

    ds_spec = get_dataset_models().get(key)
    if ds_spec is not None:
        return ds_spec.hf_repo if is_valid_hf_repo_id(ds_spec.hf_repo) else None
    if kind in ("autotag", "video_caption"):
        return _AUTOTAG_HF_REPOS.get(key)
    if kind == "autocrop":
        if key == "florence2":
            return "microsoft/Florence-2-base"
        from backend.workers._autocrop_yolo import YOLO_AUTOCROP_REGISTRY

        yolo_spec = YOLO_AUTOCROP_REGISTRY.get(key)
        return yolo_spec.hf_repo if yolo_spec is not None else None
    if kind == "upscale":
        from backend.workers._upscale_registry import UPSCALE_MODEL_SPECS

        up_spec = UPSCALE_MODEL_SPECS.get(key)
        return up_spec.hf_repo if up_spec is not None else None
    return None


def resolve_training_hf_repo(
    base_model: str,
    custom_model_path: str | None = None,
) -> str | None:
    """Map a training base model key (or custom repo ID) to a Hugging Face repo ID."""
    if base_model == "custom":
        cleaned = (custom_model_path or "").strip()
        return cleaned if is_valid_hf_repo_id(cleaned) else None
    from backend.runners.catalog.registry import get_base_models

    opt = get_base_models().get(base_model)
    if opt is None or not is_valid_hf_repo_id(opt.hf_repo):
        return None
    return opt.hf_repo.strip()


def get_model_usage_map() -> dict[str, tuple[str, int, str]]:
    """Return lowercase repo_id -> (last_used_at, use_count, last_context)."""
    usage: dict[str, tuple[str, int, str]] = {}
    try:
        with get_conn() as conn:
            rows = conn.execute(
                "SELECT repo_id, last_used_at, use_count, last_context FROM model_usage"
            ).fetchall()
        for row in rows:
            repo_key = str(row["repo_id"]).strip().lower()
            if repo_key:
                usage[repo_key] = (
                    str(row["last_used_at"]),
                    int(row["use_count"] or 0),
                    str(row["last_context"] or ""),
                )
    except (sqlite3.Error, OSError) as exc:
        logger.warning("Failed to read model usage map: %s", exc)
        return usage
    return usage


def collect_active_hf_repos() -> set[str]:
    """Return lowercase Hugging Face repo IDs referenced by currently active tasks."""
    from backend.runners.jobs import training_manager
    from backend.system.tasks import collect_active_tasks

    active_repos: set[str] = set()
    tasks = collect_active_tasks().tasks
    for task in tasks:
        repo: str | None = None
        if task.kind in ("training", "comparison"):
            job = training_manager.get_job(task.id)
            if job is not None:
                repo = resolve_training_hf_repo(job.base_model, job.config.custom_model_path)
            elif task.subtitle:
                repo = resolve_training_hf_repo(task.subtitle)
        elif task.kind in ("autotag", "autocrop", "upscale", "video_caption") and task.subtitle:
            repo = resolve_worker_hf_repo(task.kind, task.subtitle)
        if repo and is_valid_hf_repo_id(repo):
            active_repos.add(repo.strip().lower())
    return active_repos
