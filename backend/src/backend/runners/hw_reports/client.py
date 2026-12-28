"""HTTP submission client and background opt-in scheduler for hardware compatibility reports."""

from __future__ import annotations

from backend.db import get_conn
from backend.runners.hw_reports.builder import build_hardware_report_preview
from backend.runners.hw_reports.schemas import (
    HardwareReportPreviewResponse,
    HardwareReportSubmitResponse,
)
from backend.runners.hw_reports.transport import (
    maybe_auto_submit_report,
    schedule_auto_report,
    submit_report_payload,
)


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

    def _load_preview() -> HardwareReportPreviewResponse:
        job = training_manager.get_job(job_id)
        if job is None:
            raise LookupError("Training job not found")
        return build_hardware_report_preview(job)

    return submit_report_payload(
        in_flight_key=f"training:{job_id}",
        endpoint_path="/api/v1/reports",
        load_preview=_load_preview,
        update_fields=lambda **fields: training_manager._update_job_fields(job_id, **fields),
        accepted_message="Thank you! Anonymous hardware report submitted.",
    )


def maybe_auto_submit_hardware_report(job_id: str) -> None:
    """Submit a report automatically only when the user explicitly opted in via Settings."""
    from backend.runners.ai_toolkit import training_manager

    def _load_preview() -> HardwareReportPreviewResponse | None:
        job = training_manager.get_job(job_id)
        if job is None:
            return None
        return build_hardware_report_preview(job)

    maybe_auto_submit_report(
        label="hardware report submission",
        run_id=job_id,
        load_preview=_load_preview,
        read_dedupe_info=lambda: _read_stored_dedupe_info(job_id),
        submit=lambda: submit_hardware_report(job_id),
    )


def schedule_auto_hardware_report(job_id: str) -> None:
    """Fire-and-forget opt-in report submission on the active asyncio loop if available."""
    schedule_auto_report(
        f"hw-report-{job_id}",
        lambda: maybe_auto_submit_hardware_report(job_id),
    )


__all__ = [
    "maybe_auto_submit_hardware_report",
    "schedule_auto_hardware_report",
    "submit_hardware_report",
]
