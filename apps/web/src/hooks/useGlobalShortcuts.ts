import { useEffect } from "react";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import type { StudioRoute } from "@/lib/app/router";
import { toggleRightInspector } from "@/lib/app/workspace-layout";

export function useGlobalShortcuts(
  route: StudioRoute,
  openSettings: (scope?: SettingsScope) => void,
) {
  // Suppress native browser context menu on non-editable surfaces (custom shadcn ContextMenus handle right-click)
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          Boolean(target.closest("input, textarea, [contenteditable='true']")));
      if (!isEditable) {
        e.preventDefault();
      }
    };
    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);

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
