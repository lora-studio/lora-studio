import { useEffect } from "react";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import { useDesktopShellGuards } from "@/hooks/useDesktopShellGuards";
import type { StudioRoute } from "@/lib/app/router";
import { toggleRightInspector } from "@/lib/app/workspace-layout";

export function useGlobalShortcuts(
  route: StudioRoute,
  openSettings: (scope?: SettingsScope) => void,
) {
  useDesktopShellGuards();

  // Global desktop shortcuts: Ctrl/Cmd+B toggles inspector panel, Ctrl/Cmd+, opens Studio Settings
  useEffect(() => {
    const canToggleInspector =
      route.view === "project" && (route.step === "data" || route.step === "prepare");
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        if (e.key.toLowerCase() === "b" && canToggleInspector) {
          e.preventDefault();
          toggleRightInspector();
        } else if (e.key === ",") {
          e.preventDefault();
          openSettings("general");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openSettings, route]);
}
