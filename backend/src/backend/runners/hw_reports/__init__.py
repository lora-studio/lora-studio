"""Opt-in anonymous hardware compatibility reporting."""

from backend.runners.hw_reports.builder import (
    MAX_REPORT_BYTES,
    REMOTE_HW_SNAPSHOT_FILENAME,
    build_hardware_report_preview,
    compute_dedupe_key,
    detect_run_mode,
)
from backend.runners.hw_reports.client import (
    maybe_auto_submit_hardware_report,
    schedule_auto_hardware_report,
    submit_hardware_report,
)
from backend.runners.hw_reports.schemas import (
    HardwareReportHardware,
    HardwareReportPreviewResponse,
    HardwareReportProfile,
    HardwareReportResult,
    HardwareReportSubmitResponse,
    HardwareReportSystem,
    HardwareReportV1,
)

__all__ = [
    "MAX_REPORT_BYTES",
    "REMOTE_HW_SNAPSHOT_FILENAME",
    "HardwareReportHardware",
    "HardwareReportPreviewResponse",
    "HardwareReportProfile",
    "HardwareReportResult",
    "HardwareReportSubmitResponse",
    "HardwareReportSystem",
    "HardwareReportV1",
    "build_hardware_report_preview",
    "compute_dedupe_key",
    "detect_run_mode",
    "maybe_auto_submit_hardware_report",
    "schedule_auto_hardware_report",
    "submit_hardware_report",
]
