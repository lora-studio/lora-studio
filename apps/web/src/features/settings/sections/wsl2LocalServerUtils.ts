import type { SystemInfoResponse } from "@/lib/api";

export const WSL2_LOCAL_URL = "http://127.0.0.1:8420";

export function isWindowsSystem(systemInfo: SystemInfoResponse | null): boolean {
  return systemInfo?.environment.os_name.toLowerCase() === "windows";
}

export function normalizeRemoteEndpoint(raw: string): string {
  return raw.trim().replace(/\/+$/, "").toLowerCase();
}
