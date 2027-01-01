from __future__ import annotations

import importlib.metadata
import os
import sys
from pathlib import Path

from backend.path_safety import safe_subpath


def _resolve_app_version() -> str:
    try:
        return importlib.metadata.version("backend")
    except importlib.metadata.PackageNotFoundError:
        return "0.1.0"


APP_VERSION = _resolve_app_version()
APP_NAME = "LoRA Studio"


def get_data_dir() -> Path:
    """Resolve persistent application data directory."""
    env_dir = os.environ.get("LORA_STUDIO_DATA_DIR")
    if env_dir:
        base = Path(env_dir).expanduser().resolve()
    elif sys.platform == "win32":
        appdata = os.environ.get("APPDATA") or os.environ.get("LOCALAPPDATA")
        base = Path(appdata) / "lora-studio" if appdata else Path.home() / ".lora-studio"
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support" / "lora-studio"
    else:
        xdg = os.environ.get("XDG_DATA_HOME")
        base = (
            Path(xdg) / "lora-studio" if xdg else Path.home() / ".local" / "share" / "lora-studio"
        )

    base.mkdir(parents=True, exist_ok=True)
    return base


def get_projects_dir(*, create: bool = True) -> Path:
    path = get_data_dir() / "projects"
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def get_system_dir(*, create: bool = True) -> Path:
    path = get_data_dir() / "system"
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def get_project_dir(dataset_id: str, *, create: bool = True) -> Path:
    path = safe_subpath(get_projects_dir(create=create), dataset_id)
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def get_project_uploads_dir(dataset_id: str, *, create: bool = True) -> Path:
    path = safe_subpath(get_project_dir(dataset_id, create=create), "uploads")
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def get_item_variants_dir(dataset_id: str, item_id: str, *, create: bool = True) -> Path:
    variants_root = safe_subpath(get_project_uploads_dir(dataset_id, create=create), "variants")
    path = safe_subpath(variants_root, item_id)
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def get_project_thumbs_dir(dataset_id: str, *, create: bool = True) -> Path:
    path = safe_subpath(get_project_dir(dataset_id, create=create), "thumbs")
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def get_project_jobs_dir(dataset_id: str, *, create: bool = True) -> Path:
    path = safe_subpath(get_project_dir(dataset_id, create=create), "jobs")
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def get_job_work_dir(dataset_id: str, job_id: str, *, create: bool = True) -> Path:
    path = safe_subpath(get_project_jobs_dir(dataset_id, create=create), job_id)
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def is_managed_job_dir(path: Path) -> bool:
    """Return True iff ``path`` resolves to ``<data_dir>/projects/<dataset_id>/jobs/<job_id>``."""
    try:
        projects_root = get_projects_dir(create=False).resolve()
        resolved = path.resolve()
        rel = resolved.relative_to(projects_root)
    except OSError, ValueError:
        return False
    return len(rel.parts) == 3 and rel.parts[1] == "jobs"


def get_db_path() -> Path:
    return get_system_dir() / "lora_studio.db"


def get_cache_dir(*, create: bool = True) -> Path:
    path = get_system_dir(create=create) / "cache"
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def get_uv_cache_dir() -> Path:
    path = get_cache_dir() / "uv"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_pip_cache_dir() -> Path:
    path = get_cache_dir() / "pip"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_upscale_previews_dir() -> Path:
    path = get_cache_dir() / "upscale_previews"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_keyframe_cache_dir(*, create: bool = True) -> Path:
    path = get_cache_dir(create=create) / "keyframes"
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def get_staging_cache_dir(*, create: bool = True) -> Path:
    path = get_cache_dir(create=create) / "staging"
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def get_catalog_dir() -> Path:
    path = get_system_dir() / "catalog"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_custom_catalog_dir() -> Path:
    path = get_catalog_dir() / "custom"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_engines_dir() -> Path:
    path = get_system_dir() / "engines"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_ai_toolkit_dir() -> Path:
    return get_engines_dir() / "ai-toolkit"


def get_venv_python(venv_dir: Path) -> Path | None:
    candidate = (
        venv_dir / "Scripts" / "python.exe"
        if sys.platform == "win32"
        else venv_dir / "bin" / "python"
    )
    return candidate if candidate.is_file() else None


def get_ai_toolkit_venv_dir(engine_dir: Path | None = None) -> Path:
    base = engine_dir if engine_dir is not None else get_ai_toolkit_dir()
    return base / ".venv"


def get_ai_toolkit_python(engine_dir: Path | None = None) -> Path | None:
    """Locate a dedicated Python interpreter inside an ai-toolkit directory (.venv or venv)."""
    base = engine_dir if engine_dir is not None else get_ai_toolkit_dir()
    for venv_name in (".venv", "venv"):
        py = get_venv_python(base / venv_name)
        if py is not None:
            return py
    return None


def get_mflux_dir() -> Path:
    return get_engines_dir() / "mflux"


def get_mflux_venv_dir(engine_dir: Path | None = None) -> Path:
    base = engine_dir if engine_dir is not None else get_mflux_dir()
    return base / ".venv"


def get_mflux_python(engine_dir: Path | None = None) -> Path | None:
    return get_venv_python(get_mflux_venv_dir(engine_dir))


def get_mflux_train_bin(engine_dir: Path | None = None) -> Path | None:
    venv_dir = get_mflux_venv_dir(engine_dir)
    candidate = (
        venv_dir / "Scripts" / "mflux-train.exe"
        if sys.platform == "win32"
        else venv_dir / "bin" / "mflux-train"
    )
    return candidate if candidate.is_file() else None


def get_mflux_generate_bin(engine_dir: Path | None = None) -> Path | None:
    venv_dir = get_mflux_venv_dir(engine_dir)
    candidate = (
        venv_dir / "Scripts" / "mflux-generate.exe"
        if sys.platform == "win32"
        else venv_dir / "bin" / "mflux-generate"
    )
    return candidate if candidate.is_file() else None


def get_ml_venv_dir() -> Path:
    return get_system_dir() / "ml-venv"


def get_ml_python() -> Path | None:
    return get_venv_python(get_ml_venv_dir())


def get_backend_src_dir() -> Path:
    # config.py lives at <backend>/src/backend/config.py -> parents[1] is <backend>/src
    return Path(__file__).resolve().parents[1]
