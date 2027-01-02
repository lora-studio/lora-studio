from __future__ import annotations

import asyncio
import uuid
from pathlib import Path
from typing import Any

from backend.config import get_backend_src_dir, get_item_variants_dir
from backend.dataset import service
from backend.dataset.media.buckets import assign_bucket, bucket_low_res_threshold, low_res_threshold
from backend.dataset.schemas import DatasetItem, UpscaleJobStatus, UpscaleStartRequest
from backend.dataset.workers.worker_base import BaseDatasetWorkerManager
from backend.path_safety import safe_subpath
from backend.runners.catalog.registry import get_dataset_models
from backend.system.settings import get_app_settings
from backend.system.storage import resolve_worker_hf_repo, touch_model_usage


class UpscaleManager(BaseDatasetWorkerManager[UpscaleJobStatus]):
    status_cls = UpscaleJobStatus
    worker_script = get_backend_src_dir() / "backend" / "workers" / "upscale_worker.py"
    job_label = "upscaling"
    manifest_prefix = "lora_studio_upscale"
    item_progress_verb = "Upscaled"
    task_kind = "upscale"
    offline_models = frozenset({"lanczos"})
    cancelled_message = "Upscaling cancelled and VRAM released."
    finished_message = "Upscaling finished."

    async def start(self, dataset_id: str, req: UpscaleStartRequest) -> UpscaleJobStatus:
        self._check_not_running(dataset_id)

        ds = await asyncio.to_thread(service.get_dataset, dataset_id)
        if ds is None:
            raise service.DatasetNotFoundError("Dataset not found")

        spec = await asyncio.to_thread(lambda: get_dataset_models(task="upscale").get(req.model))
        if spec is None:
            raise ValueError(f"Unknown upscale model: {req.model}")
        driver = spec.resolved_driver()

        all_items = [
            it
            for it in await asyncio.to_thread(service.list_items, dataset_id)
            if it.status != "excluded"
        ]
        if req.item_ids is not None:
            selected = set(req.item_ids)
            all_items = [it for it in all_items if it.id in selected]

        default_threshold = low_res_threshold(ds.target_resolution)
        threshold = req.min_short_side or default_threshold
        if req.only_low_res:
            if threshold > default_threshold:
                target_items = [
                    it
                    for it in all_items
                    if min(it.effective_width, it.effective_height) < threshold
                ]
            else:
                target_items = [
                    it
                    for it in all_items
                    if min(it.effective_width, it.effective_height)
                    < bucket_low_res_threshold(
                        assign_bucket(it.width, it.height, ds.target_resolution, it.crop)[0],
                        threshold,
                    )
                ]
        else:
            target_items = all_items

        if not target_items:
            return self._complete_empty(
                dataset_id, req.model, f"No images below {threshold}px require upscaling."
            )

        job_id = uuid.uuid4().hex[:10]

        def _prepare_targets() -> tuple[dict[str, Any], list[dict[str, str]]]:
            t_map: dict[str, Path] = {}
            m_items: list[dict[str, str]] = []
            for it in target_items:
                base_path = service.resolve_upscale_base_path(dataset_id, it)
                variants_dir = get_item_variants_dir(dataset_id, it.id, create=True)
                suffix = base_path.suffix or ".png"
                staging_path = safe_subpath(variants_dir, f".staging_{job_id}_{it.id}{suffix}")
                t_map[it.id] = staging_path
                m_items.append(
                    {
                        "id": it.id,
                        "source_path": str(base_path),
                        "target_path": str(staging_path),
                    }
                )
            ctx: dict[str, Any] = {
                "model": req.model,
                "scale": req.scale,
                "items": t_map,
            }
            return ctx, m_items

        worker_context, manifest_items = await asyncio.to_thread(_prepare_targets)
        settings = await asyncio.to_thread(get_app_settings)

        manifest = {
            "job_id": job_id,
            "dataset_id": dataset_id,
            "model": req.model,
            "driver": driver,
            "hf_model_id": spec.hf_repo,
            "filename": spec.filename,
            "tile_size": spec.runtime.tile_size,
            "overlap": spec.runtime.overlap,
            "scale": req.scale,
            "offline_first": settings.hf_offline_first,
            "items": manifest_items,
        }

        await asyncio.to_thread(
            touch_model_usage,
            resolve_worker_hf_repo("upscale", req.model),
            "upscale",
        )
        return await self._launch_worker(
            dataset_id=dataset_id,
            job_id=job_id,
            model_name=req.model,
            total=len(target_items),
            start_message=f"Starting {req.model} upscaler...",
            manifest=manifest,
            context=worker_context,
            profile={
                "scale": req.scale,
                "tile_size": spec.runtime.tile_size if not spec.offline else None,
            },
        )

    def _handle_item_event(
        self,
        dataset_id: str,
        payload: dict[str, Any],
        context: Any,
    ) -> DatasetItem | None:
        item_id = str(payload["item_id"])
        if not isinstance(context, dict):
            return None
        items_map = context.get("items")
        if not isinstance(items_map, dict):
            return None
        staging_path = items_map.get(item_id)
        if not isinstance(staging_path, Path) or not staging_path.is_file():
            return None
        model_name = str(context["model"])
        scale = int(context["scale"])
        try:
            variant = service.save_item_upscale_variant(
                dataset_id,
                item_id,
                model=model_name,
                scale=scale,
                rendered_path=staging_path,
            )
            return service.activate_item_variant(dataset_id, item_id, variant.id)
        except LookupError:
            staging_path.unlink(missing_ok=True)
            return None

    def _cleanup_context(self, context: Any) -> None:
        if not isinstance(context, dict):
            return
        items_map = context.get("items")
        if not isinstance(items_map, dict):
            return
        for staging_path in items_map.values():
            if isinstance(staging_path, Path):
                staging_path.unlink(missing_ok=True)


upscale_manager = UpscaleManager()
