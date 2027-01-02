import { notifyActiveJobsChanged } from "@/lib/app/jobs-events";
import { downloadBlobResponse, request } from "./client";
import type {
  ActiveTasksResponse,
  AppSettingsResponse,
  AppSettingsUpdate,
  AuthSessionResponse,
  CleanCachesRequest,
  CleanJobArtifactsRequest,
  DataDirMigrationPrepResponse,
  DeleteCachedModelsRequest,
  DiagnosticReportRequest,
  DiagnosticReportResponse,
  DiskProbeRequest,
  DiskUsageInfo,
  HardwareCapabilitiesResponse,
  HeadlessRestartResponse,
  HeadlessUpdateStatus,
  HealthResponse,
  HfTokenRevealResponse,
  HfTokenValidationRequest,
  HfTokenValidationResponse,
  HostAccessRotateResponse,
  HostAccessStatusResponse,
  HostAccessTokenRevealResponse,
  ModelDiscoveryResponse,
  ModelPathCreateRequest,
  ModelPathToggleRequest,
  ModelStorageResponse,
  ModelStorageUpdateRequest,
  PresetScope,
  ReleaseInfoResponse,
  RemoteServerConfigResponse,
  RemoteServerConfigUpdate,
  RemoteServerProbeRequest,
  RemoteServerProbeResponse,
  RemoteServerUpdateRequest,
  RemoteServerUpdateResponse,
  RemoteTokenRevealResponse,
  RuntimeInstallStatus,
  StorageCleanupResult,
  StorageOverviewResponse,
  SystemInfoResponse,
  UserPreset,
  UserPresetCreate,
  UserPresetListResponse,
  UserPresetUpdate,
  UserPresetUpsert,
} from "./types";

export const systemApi = {
  getHealth: () => request<HealthResponse>("/api/health"),
  getAuthSession: () => request<AuthSessionResponse>("/api/auth/session"),
  createAuthSession: (token?: string) =>
    request<AuthSessionResponse>("/api/auth/session", {
      method: "POST",
      body: JSON.stringify(token ? { token } : {}),
    }),
  deleteAuthSession: () => request<AuthSessionResponse>("/api/auth/session", { method: "DELETE" }),
  getSystemInfo: () => request<SystemInfoResponse>("/api/system/info"),
  getHardwareCapabilities: () => request<HardwareCapabilitiesResponse>("/api/system/capabilities"),
  generateDiagnosticReport: (body?: DiagnosticReportRequest) =>
    request<DiagnosticReportResponse>("/api/system/diagnostics/report", {
      method: "POST",
      body: JSON.stringify(body ?? {}),
    }),
  downloadDiagnosticBundle: (body?: DiagnosticReportRequest) =>
    downloadBlobResponse(
      "/api/system/diagnostics/bundle",
      body ?? {},
      "lora-studio-diagnostics.zip",
    ),
  getActiveTasks: (signal?: AbortSignal) =>
    request<ActiveTasksResponse>("/api/system/active-tasks", signal ? { signal } : undefined),
  stopActiveTasks: async (signal?: AbortSignal) => {
    const res = await request<ActiveTasksResponse>("/api/system/stop-active-tasks", {
      method: "POST",
      ...(signal ? { signal } : {}),
    });
    notifyActiveJobsChanged();
    return res;
  },
  getAppSettings: () => request<AppSettingsResponse>("/api/system/settings"),
  revealHfToken: () => request<HfTokenRevealResponse>("/api/system/settings/hf-token"),
  validateHfToken: (body: HfTokenValidationRequest) =>
    request<HfTokenValidationResponse>("/api/system/settings/validate-hf-token", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateAppSettings: (body: AppSettingsUpdate) =>
    request<AppSettingsResponse>("/api/system/settings", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  getModelStorage: () => request<ModelStorageResponse>("/api/system/models/storage"),
  probeDiskUsage: (body: DiskProbeRequest) =>
    request<DiskUsageInfo>("/api/system/storage/probe-disk", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  prepareDataDirMigration: () =>
    request<DataDirMigrationPrepResponse>("/api/system/storage/prepare-migration", {
      method: "POST",
    }),
  getStorageOverview: () => request<StorageOverviewResponse>("/api/system/storage/overview"),
  cleanStorageCaches: (body: CleanCachesRequest) =>
    request<StorageCleanupResult>("/api/system/storage/clean-caches", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  cleanJobArtifacts: (body: CleanJobArtifactsRequest) =>
    request<StorageCleanupResult>("/api/system/storage/clean-job-artifacts", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteCachedModels: (body: DeleteCachedModelsRequest) =>
    request<StorageCleanupResult>("/api/system/storage/models/delete", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateModelStorage: (body: ModelStorageUpdateRequest) =>
    request<ModelStorageResponse>("/api/system/models/storage", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  addModelPath: (body: ModelPathCreateRequest) =>
    request<ModelStorageResponse>("/api/system/models/paths", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  toggleModelPath: (pathId: string, body: ModelPathToggleRequest) =>
    request<ModelStorageResponse>(`/api/system/models/paths/${encodeURIComponent(pathId)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  removeModelPath: (pathId: string) =>
    request<ModelStorageResponse>(`/api/system/models/paths/${encodeURIComponent(pathId)}`, {
      method: "DELETE",
    }),
  discoverModelPaths: () =>
    request<ModelDiscoveryResponse>("/api/system/models/discover", { method: "POST" }),
  scanModelPaths: () =>
    request<ModelStorageResponse>("/api/system/models/scan", { method: "POST" }),
  getMlRuntimeStatus: () => request<RuntimeInstallStatus>("/api/system/runtime/status"),
  installVlmRuntime: async () => {
    const res = await request<RuntimeInstallStatus>("/api/system/runtime/install-vlm", {
      method: "POST",
    });
    notifyActiveJobsChanged();
    return res;
  },
  stopVlmRuntimeInstall: async () => {
    const res = await request<RuntimeInstallStatus>("/api/system/runtime/stop", {
      method: "POST",
    });
    notifyActiveJobsChanged();
    return res;
  },
  getHeadlessUpdateStatus: () => request<HeadlessUpdateStatus>("/api/system/update/status"),
  checkHeadlessUpdate: () =>
    request<HeadlessUpdateStatus>("/api/system/update/check", { method: "POST" }),
  installHeadlessUpdate: () =>
    request<HeadlessUpdateStatus>("/api/system/update/install", { method: "POST" }),
  restartForHeadlessUpdate: () =>
    request<HeadlessRestartResponse>("/api/system/update/restart", { method: "POST" }),
  getUpdateReleaseInfo: (tag: string, mode: "desktop" | "headless" | "web" = "desktop") =>
    request<ReleaseInfoResponse>(
      `/api/system/update/release-info?tag=${encodeURIComponent(tag)}&mode=${encodeURIComponent(mode)}`,
    ),
  getRemoteServerConfig: () => request<RemoteServerConfigResponse>("/api/system/remote"),
  updateRemoteServerConfig: (body: RemoteServerConfigUpdate) =>
    request<RemoteServerConfigResponse>("/api/system/remote", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  probeRemoteServer: (body?: RemoteServerProbeRequest) =>
    request<RemoteServerProbeResponse>("/api/system/remote/probe", {
      method: "POST",
      body: JSON.stringify(body ?? {}),
    }),
  updateRemoteServer: (body?: RemoteServerUpdateRequest) =>
    request<RemoteServerUpdateResponse>("/api/system/remote/update", {
      method: "POST",
      body: JSON.stringify(body ?? {}),
    }),
  revealRemoteServerToken: () => request<RemoteTokenRevealResponse>("/api/system/remote/token"),
  getHostAccessStatus: () => request<HostAccessStatusResponse>("/api/system/remote/host"),
  revealHostAccessToken: () =>
    request<HostAccessTokenRevealResponse>("/api/system/remote/host/reveal"),
  rotateHostAccessToken: () =>
    request<HostAccessRotateResponse>("/api/system/remote/host/token", { method: "POST" }),
  revokeHostAccessToken: () =>
    request<HostAccessStatusResponse>("/api/system/remote/host/token", { method: "DELETE" }),
  listUserPresets: (scope?: PresetScope) =>
    request<UserPresetListResponse>(
      scope ? `/api/system/presets?scope=${encodeURIComponent(scope)}` : "/api/system/presets",
    ),
  createUserPreset: (scope: PresetScope, body: UserPresetCreate) =>
    request<UserPreset>(`/api/system/presets/${encodeURIComponent(scope)}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  upsertUserPreset: (scope: PresetScope, presetId: string, body: UserPresetUpsert) =>
    request<UserPreset>(
      `/api/system/presets/${encodeURIComponent(scope)}/${encodeURIComponent(presetId)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  updateUserPreset: (scope: PresetScope, presetId: string, body: UserPresetUpdate) =>
    request<UserPreset>(
      `/api/system/presets/${encodeURIComponent(scope)}/${encodeURIComponent(presetId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),
  deleteUserPreset: (scope: PresetScope, presetId: string) =>
    request<void>(
      `/api/system/presets/${encodeURIComponent(scope)}/${encodeURIComponent(presetId)}`,
      {
        method: "DELETE",
      },
    ),
};
