"""HTTP submission client and background opt-in scheduler for hardware compatibility reports."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import threading
import urllib.error
import urllib.request
from datetime import UTC, datetime
from typing import Any

from backend.config import APP_VERSION
from backend.db import get_conn
from backend.runners.hw_reports.builder import build_hardware_report_preview
from backend.runners.hw_reports.schemas import HardwareReportSubmitResponse
from backend.system.settings import get_app_settings

logger = logging.getLogger(__name__)

_SUBMIT_TIMEOUT_SEC = 10.0
_IN_FLIGHT_LOCK = threading.Lock()
_IN_FLIGHT_JOBS: set[str] = set()
_BACKGROUND_TASKS: set[asyncio.Task[None]] = set()


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _extract_error_message(raw_body: bytes, http_status: int) -> str:
    text = raw_body.decode("utf-8", errors="replace").strip()
    if text:
        with contextlib.suppress(json.JSONDecodeError, TypeError):
            parsed = json.loads(text)
            if isinstance(parsed, dict) and isinstance(parsed.get("error"), str):
                return parsed["error"].strip()[:240]
        return text[:240]
    return f"HTTP {http_status}"


def _read_stored_dedupe_info(job_id: str) -> tuple[str | None, str | None]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT hw_report_status, hw_report_dedupe_key FROM training_jobs WHERE id = ?",
            (job_id,),
        ).fetchone()
    if row is None:
        return (None, None)
    return (
        str(row["hw_report_status"]) if row["hw_report_status"] else None,
        str(row["hw_report_dedupe_key"]) if row["hw_report_dedupe_key"] else None,
    )


def submit_hardware_report(job_id: str) -> HardwareReportSubmitResponse:
    """Validate and submit an anonymous HardwareReportV1 payload for the given training job."""
    from backend.runners.ai_toolkit import training_manager

    with _IN_FLIGHT_LOCK:
        if job_id in _IN_FLIGHT_JOBS:
            return HardwareReportSubmitResponse(
                status="error",
                message="A hardware report submission is already in progress for this run.",
            )
        _IN_FLIGHT_JOBS.add(job_id)

    try:
        job = training_manager.get_job(job_id)
        if job is None:
            raise LookupError("Training job not found")

        preview = build_hardware_report_preview(job)
        if not preview.eligible or preview.payload is None:
            reason = preview.ineligible_reason or "Run is not eligible for hardware reporting."
            return HardwareReportSubmitResponse(status="ineligible", message=reason)

        payload_dict = preview.payload.model_dump(mode="json")
        body_bytes = json.dumps(payload_dict, separators=(",", ":")).encode("utf-8")
        endpoint = f"{preview.api_url.rstrip('/')}/api/v1/reports"

        headers: dict[str, str] = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": f"LoRA-Studio/{APP_VERSION}",
        }
        maintainer_token = os.environ.get("LORA_STUDIO_MAINTAINER_TOKEN", "").strip()
        if maintainer_token:
            headers["X-Maintainer-Token"] = maintainer_token

        req = urllib.request.Request(endpoint, data=body_bytes, headers=headers, method="POST")
        now = _now_iso()

        try:
            with urllib.request.urlopen(req, timeout=_SUBMIT_TIMEOUT_SEC) as resp:
                status_code = int(getattr(resp, "status", resp.getcode()))
                raw_resp = resp.read()
        except urllib.error.HTTPError as exc:
            detail = _extract_error_message(exc.read(), exc.code)
            training_manager._update_job_fields(
                job_id,
                hw_report_status="failed",
                hw_report_error=detail,
            )
            return HardwareReportSubmitResponse(
                status="error",
                message=f"Could not submit report: {detail}",
                http_status=exc.code,
            )
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            detail = f"Network error: {exc}"
            training_manager._update_job_fields(
                job_id,
                hw_report_status="failed",
                hw_report_error=detail[:240],
            )
            return HardwareReportSubmitResponse(
                status="error",
                message="Could not reach api.lora-studio.rodio.sh. Please try again later.",
            )

        parsed_resp: dict[str, Any] = {}
        with contextlib.suppress(json.JSONDecodeError, UnicodeDecodeError):
            candidate = json.loads(raw_resp.decode("utf-8", errors="replace"))
            if isinstance(candidate, dict):
                parsed_resp = candidate

        if status_code == 201:
            report_id = str(parsed_resp["id"]) if parsed_resp.get("id") else None
            verified = bool(parsed_resp.get("verified"))
            gpu_slug = str(parsed_resp["gpu_slug"]) if parsed_resp.get("gpu_slug") else None
            vram_tier = str(parsed_resp["vram_tier"]) if parsed_resp.get("vram_tier") else None
            training_manager._update_job_fields(
                job_id,
                hw_report_status="submitted",
                hw_report_id=report_id,
                hw_report_submitted_at=now,
                hw_report_error=None,
                hw_report_dedupe_key=preview.payload.dedupe_key,
            )
            return HardwareReportSubmitResponse(
                status="accepted",
                message="Thank you! Anonymous hardware report submitted.",
                report_id=report_id,
                verified=verified,
                gpu_slug=gpu_slug,
                vram_tier=vram_tier,
                http_status=201,
            )

        if status_code == 200 and parsed_resp.get("status") == "duplicate":
            training_manager._update_job_fields(
                job_id,
                hw_report_status="duplicate",
                hw_report_submitted_at=now,
                hw_report_error=None,
                hw_report_dedupe_key=preview.payload.dedupe_key,
            )
            return HardwareReportSubmitResponse(
                status="duplicate",
                message="This run was already reported.",
                http_status=200,
            )

        detail = f"Unexpected response (HTTP {status_code})"
        training_manager._update_job_fields(
            job_id,
            hw_report_status="failed",
            hw_report_error=detail,
        )
        return HardwareReportSubmitResponse(
            status="error",
            message=detail,
            http_status=status_code,
        )
    finally:
        with _IN_FLIGHT_LOCK:
            _IN_FLIGHT_JOBS.discard(job_id)


def maybe_auto_submit_hardware_report(job_id: str) -> None:
    """Submit a report automatically only when the user explicitly opted in via Settings."""
    try:
        settings = get_app_settings()
        if not settings.hardware_reports_enabled:
            return

        from backend.runners.ai_toolkit import training_manager

        job = training_manager.get_job(job_id)
        if job is None:
            return

        preview = build_hardware_report_preview(job)
        if not preview.eligible or preview.payload is None:
            return

        stored_status, stored_key = _read_stored_dedupe_info(job_id)
        if stored_status in {"submitted", "duplicate"} and stored_key == preview.payload.dedupe_key:
            return

        submit_hardware_report(job_id)
    except Exception as exc:
        logger.warning("Auto hardware report submission skipped for %s: %s", job_id, exc)


def schedule_auto_hardware_report(job_id: str) -> None:
    """Fire-and-forget opt-in report submission on the active asyncio loop if available."""
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    task = loop.create_task(
        asyncio.to_thread(maybe_auto_submit_hardware_report, job_id),
        name=f"hw-report-{job_id}",
    )
    _BACKGROUND_TASKS.add(task)
    task.add_done_callback(_BACKGROUND_TASKS.discard)


__all__ = [
    "maybe_auto_submit_hardware_report",
    "schedule_auto_hardware_report",
    "submit_hardware_report",
]
