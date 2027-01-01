from __future__ import annotations

from fastapi import APIRouter

from backend.system.router.auth import router as auth_router
from backend.system.router.info import router as info_router
from backend.system.router.models import router as models_router
from backend.system.router.presets import router as presets_router
from backend.system.router.runtime import router as runtime_router
from backend.system.router.settings import router as settings_router
from backend.system.router.updater import router as updater_router
from backend.system.storage import storage_router

router = APIRouter(tags=["system"])
router.include_router(storage_router)
router.include_router(auth_router)
router.include_router(info_router)
router.include_router(settings_router)
router.include_router(models_router)
router.include_router(presets_router)
router.include_router(runtime_router)
router.include_router(updater_router)

__all__ = ["router"]
