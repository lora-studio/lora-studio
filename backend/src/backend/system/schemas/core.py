from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

VramTier = Literal["cpu", "8gb", "12gb", "16gb", "24gb_plus"]
GpuVendor = Literal["nvidia", "amd", "apple", "intel", "cpu"]


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    version: str
    uptime_seconds: float
    data_dir: str
    auth_required: bool = False


class AuthSessionLoginRequest(BaseModel):
    token: str | None = None


class AuthSessionResponse(BaseModel):
    auth_required: bool = False
    authenticated: bool = True
    cookie_active: bool = False


class GpuInfo(BaseModel):
    index: int
    vendor: GpuVendor = "nvidia"
    name: str
    vram_total_mb: int
    vram_used_mb: int
    vram_free_mb: int
    utilization_pct: int | None = None
    temperature_c: int | None = None
    power_watts: float | None = None
    compute_capability: str | None = None
    rocm_version: str | None = None
    architecture: str | None = None
    supports_bf16: bool = False
    supports_fp8: bool = False
    driver_version: str | None = None
    cuda_version: str | None = None


class CpuInfo(BaseModel):
    physical_cores: int
    logical_cores: int
    usage_pct: float


class MemoryInfo(BaseModel):
    total_mb: int
    used_mb: int
    available_mb: int
    usage_pct: float


class EnvironmentInfo(BaseModel):
    os_name: str
    os_version: str
    python_version: str
    is_wsl: bool = False
    torch_installed: bool = False
    torch_version: str | None = None
    torch_cuda_available: bool = False
    torch_rocm_available: bool = False
    torch_mps_available: bool = False
    transformers_installed: bool = False
    bitsandbytes_installed: bool = False
    mlx_vlm_installed: bool = False
    spandrel_installed: bool = False
    onnxruntime_installed: bool = False
    ml_venv_path: str | None = None
    ai_toolkit_installed: bool = False
    ai_toolkit_ready: bool = False
    ai_toolkit_path: str | None = None
    mflux_installed: bool = False
    mflux_ready: bool = False
    mflux_path: str | None = None
    ffmpeg_available: bool = False
    ffmpeg_source: Literal["system", "bundled"] | None = None


class RuntimeInstallStatus(BaseModel):
    status: Literal["idle", "installing", "ready", "failed"] = "idle"
    progress: int = 0
    message: str = ""
    error: str | None = None


HeadlessUpdatePhase = Literal[
    "idle",
    "unsupported",
    "checking",
    "up-to-date",
    "available",
    "downloading",
    "syncing",
    "ready-to-restart",
    "restarting",
    "error",
]


class HeadlessUpdateStatus(BaseModel):
    supported: bool = False
    can_install: bool = False
    unsupported_reason: str | None = None
    current_version: str = ""
    status: HeadlessUpdatePhase = "idle"
    available_version: str | None = None
    release_date: str | None = None
    release_notes: str | None = None
    download_size_bytes: int | None = None
    downloaded_bytes: int = 0
    total_bytes: int | None = None
    progress_pct: int | None = None
    message: str = ""
    error: str | None = None
    last_checked_at: str | None = None


class ReleaseInfoResponse(BaseModel):
    tag: str
    version: str
    html_url: str
    published_at: str | None = None
    body: str | None = None
    asset_name: str | None = None
    asset_size_bytes: int | None = None


class HeadlessRestartResponse(BaseModel):
    restarting: bool
    message: str


class SystemInfoResponse(BaseModel):
    gpus: list[GpuInfo] = Field(default_factory=list)
    gpu_error: str | None = None
    cpu: CpuInfo
    memory: MemoryInfo
    environment: EnvironmentInfo
    recommended_vram_tier: VramTier
    timestamp: str
