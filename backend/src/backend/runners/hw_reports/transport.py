"""Shared HTTP submission transport and background scheduling for hardware reports."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import threading
import urllib.error
import urllib.request
from collections.abc import Callable
from typing import Any, Protocol

from backend.config import APP_VERSION
from backend.runners.hw_reports.schemas import HardwareReportSubmitResponse
from backend.system.settings import get_app_settings
from backend.utils import utc_now_iso

logger = logging.getLogger(__name__)

_SUBMIT_TIMEOUT_SEC = 10.0
_IN_FLIGHT_LOCK = threading.Lock()
_IN_FLIGHT_KEYS: set[str] = set()
_BACKGROUND_TASKS: set[asyncio.Task[None]] = set()


class _ReportPayloadLike(Protocol):
    dedupe_key: str

    def model_dump(self, *, mode: str = ...) -> dict[str, Any]: ...


class _ReportPreviewLike(Protocol):
    eligible: bool
    ineligible_reason: str | None
    api_url: str
    payload: _ReportPayloadLike | None


def extract_error_message(raw_body: bytes, http_status: int) -> str:
    text = raw_body.decode("utf-8", errors="replace").strip()
    if text:
        with contextlib.suppress(json.JSONDecodeError, TypeError):
            parsed = json.loads(text)
            if isinstance(parsed, dict) and isinstance(parsed.get("error"), str):
                return parsed["error"].strip()[:240]
        return text[:240]
    return f"HTTP {http_status}"


def submit_report_payload(
    *,
    in_flight_key: str,
    endpoint_path: str,
    load_preview: Callable[[], _ReportPreviewLike],
    update_fields: Callable[..., None],
    accepted_message: str,
) -> HardwareReportSubmitResponse:
    """Validate and POST an anonymous hardware report payload with in-flight deduplication."""
    with _IN_FLIGHT_LOCK:
        if in_flight_key in _IN_FLIGHT_KEYS:
            return HardwareReportSubmitResponse(
                status="error",
                message="A hardware report submission is already in progress for this run.",
            )
        _IN_FLIGHT_KEYS.add(in_flight_key)

    try:
        preview = load_preview()
        if not preview.eligible or preview.payload is None:
            reason = preview.ineligible_reason or "Run is not eligible for hardware reporting."
            return HardwareReportSubmitResponse(status="ineligible", message=reason)

        payload_dict = preview.payload.model_dump(mode="json")
        body_bytes = json.dumps(payload_dict, separators=(",", ":")).encode("utf-8")
        endpoint = f"{preview.api_url.rstrip('/')}/{endpoint_path.lstrip('/')}"

        headers: dict[str, str] = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": f"LoRA-Studio/{APP_VERSION}",
        }
        maintainer_token = os.environ.get("LORA_STUDIO_MAINTAINER_TOKEN", "").strip()
        if maintainer_token:
            headers["X-Maintainer-Token"] = maintainer_token

        req = urllib.request.Request(endpoint, data=body_bytes, headers=headers, method="POST")
        now = utc_now_iso()

        try:
            with urllib.request.urlopen(req, timeout=_SUBMIT_TIMEOUT_SEC) as resp:
                status_code = int(getattr(resp, "status", resp.getcode()))
                raw_resp = resp.read()
        except urllib.error.HTTPError as exc:
            detail = extract_error_message(exc.read(), exc.code)
            update_fields(hw_report_status="failed", hw_report_error=detail)
            return HardwareReportSubmitResponse(
                status="error",
                message=f"Could not submit report: {detail}",
                http_status=exc.code,
            )
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            detail = f"Network error: {exc}"
            update_fields(hw_report_status="failed", hw_report_error=detail[:240])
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
            update_fields(
                hw_report_status="submitted",
                hw_report_id=report_id,
                hw_report_submitted_at=now,
                hw_report_error=None,
                hw_report_dedupe_key=preview.payload.dedupe_key,
            )
            return HardwareReportSubmitResponse(
                status="accepted",
                message=accepted_message,
                report_id=report_id,
                verified=verified,
                gpu_slug=gpu_slug,
                vram_tier=vram_tier,
                http_status=201,
            )

        if status_code == 200 and parsed_resp.get("status") == "duplicate":
            update_fields(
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
        update_fields(hw_report_status="failed", hw_report_error=detail)
        return HardwareReportSubmitResponse(
            status="error",
            message=detail,
            http_status=status_code,
        )
    finally:
        with _IN_FLIGHT_LOCK:
            _IN_FLIGHT_KEYS.discard(in_flight_key)


def maybe_auto_submit_report(
    *,
    label: str,
    run_id: str,
    load_preview: Callable[[], _ReportPreviewLike | None],
    read_dedupe_info: Callable[[], tuple[str | None, str | None]],
    submit: Callable[[], HardwareReportSubmitResponse],
) -> None:
    """Submit a report automatically only when opted in via Settings and not already submitted."""
    try:
        settings = get_app_settings()
        if not settings.hardware_reports_enabled:
            return

        preview = load_preview()
        if preview is None or not preview.eligible or preview.payload is None:
            return

        stored_status, stored_key = read_dedupe_info()
        if stored_status in {"submitted", "duplicate"} and stored_key == preview.payload.dedupe_key:
            return

        submit()
    except Exception as exc:
        logger.warning("Auto %s skipped for %s: %s", label, run_id, exc)


def schedule_auto_report(task_name: str, worker: Callable[[], None]) -> None:
    """Fire-and-forget opt-in report submission on the active asyncio loop if available."""
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    task = loop.create_task(asyncio.to_thread(worker), name=task_name)
    _BACKGROUND_TASKS.add(task)
    task.add_done_callback(_BACKGROUND_TASKS.discard)


__all__ = [
    "extract_error_message",
    "maybe_auto_submit_report",
    "schedule_auto_report",
    "submit_report_payload",
]
