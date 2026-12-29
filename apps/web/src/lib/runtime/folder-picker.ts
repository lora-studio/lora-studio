import { isTauriRuntime } from "@/lib/runtime/backend-lifecycle";

export function canPickNativeFolder(): boolean {
  return isTauriRuntime();
}

export async function pickNativeFolder(options?: {
  title?: string;
  defaultPath?: string;
}): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    directory: true,
    multiple: false,
    title: options?.title,
    defaultPath: options?.defaultPath,
  });
  return typeof selected === "string" && selected.trim() ? selected : null;
}
