"""HTTP submission client and background opt-in scheduler for Dataset Studio HW reports."""

from __future__ import annotations

from backend.dataset.workers.worker_runs import (
    get_dataset_worker_run,
    update_dataset_worker_run_fields,
)
from backend.runners.hw_reports.dataset_builder import build_dataset_hardware_report_preview
from backend.runners.hw_reports.dataset_schemas import DatasetHardwareReportPreviewResponse
from backend.runners.hw_reports.schemas import HardwareReportSubmitResponse
from backend.runners.hw_reports.transport import (
    maybe_auto_submit_report,
    schedule_auto_report,
    submit_report_payload,
)


def submit_dataset_hardware_report(run_id: str) -> HardwareReportSubmitResponse:
    """Validate and submit an anonymous DatasetHardwareReportV1 payload for a worker run."""

    def _load_preview() -> DatasetHardwareReportPreviewResponse:
        run = get_dataset_worker_run(run_id)
        if run is None:
            raise LookupError("Dataset worker run not found")
        return build_dataset_hardware_report_preview(run)

    return submit_report_payload(
        in_flight_key=f"dataset:{run_id}",
        endpoint_path="/api/v1/dataset/reports",
        load_preview=_load_preview,
        update_fields=lambda **fields: update_dataset_worker_run_fields(run_id, **fields),
        accepted_message="Thank you! Anonymous dataset hardware report submitted.",
    )


def maybe_auto_submit_dataset_hardware_report(run_id: str) -> None:
    """Submit a dataset report automatically only when opted in via Settings."""
    cached_dedupe: list[tuple[str | None, str | None]] = []

    def _load_preview() -> DatasetHardwareReportPreviewResponse | None:
        run = get_dataset_worker_run(run_id)
        if run is None:
            return None
        cached_dedupe.clear()
        cached_dedupe.append((run.hw_report_status, run.hw_report_dedupe_key))
        return build_dataset_hardware_report_preview(run)

    maybe_auto_submit_report(
        label="dataset hardware report",
        run_id=run_id,
        load_preview=_load_preview,
        read_dedupe_info=lambda: cached_dedupe[0] if cached_dedupe else (None, None),
        submit=lambda: submit_dataset_hardware_report(run_id),
    )


def schedule_auto_dataset_hardware_report(run_id: str) -> None:
    """Fire-and-forget opt-in dataset report submission on the active asyncio loop."""
    schedule_auto_report(
        f"dataset-hw-report-{run_id}",
        lambda: maybe_auto_submit_dataset_hardware_report(run_id),
    )


__all__ = [
    "maybe_auto_submit_dataset_hardware_report",
    "schedule_auto_dataset_hardware_report",
    "submit_dataset_hardware_report",
]
