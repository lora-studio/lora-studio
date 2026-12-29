import { useEffect } from "react";
import {
  findCodeContainer,
  findTextEditableTarget,
  isMacPlatform,
  selectElementContents,
  toElement,
} from "@/lib/app/text-context-menu";
import { isTauriRuntime } from "@/lib/runtime/backend-lifecycle";

const BLOCKED_CTRL_KEYS = new Set([
  "r", // reload / hard reload
  "f", // browser find
  "g", // find next / previous
  "p", // print
  "s", // save webpage (photo editor Ctrl+S runs earlier on document)
  "u", // view source
  "o", // open file
  "j", // downloads
  "h", // history
  "d", // bookmark
  "l", // address bar
  "t", // new / reopen tab
  "n", // new window
]);

const BLOCKED_ZOOM_KEYS = new Set(["+", "=", "-", "_", "0"]);
const BLOCKED_FUNCTION_KEYS = new Set(["F1", "F3", "F5", "F7"]);
const DEVTOOLS_SHIFT_KEYS = new Set(["i", "j", "c"]);

function invokeToggleDevtools(): void {
  void import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke("toggle_devtools"))
    .catch(() => {});
}

/**
 * Cross-platform desktop shell guards (active inside Tauri runtime).
 * Complements WebView2's `browser_accelerator_keys(false)` and protects Linux/macOS too.
 */
export function useDesktopShellGuards(): void {
  useEffect(() => {
    if (!isTauriRuntime()) return;

    const isMac = isMacPlatform();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      const keyLower = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      // Preserve Alt+Left / Alt+Right history navigation on Windows/Linux
      // (WebView2 disables its built-in binding when browser_accelerator_keys is false).
      if (!isMac && e.altKey && !mod && !e.shiftKey) {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          window.history.back();
          return;
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          window.history.forward();
          return;
        }
      }

      // Allow toggling DevTools in dev builds even with browser_accelerator_keys disabled.
      if (import.meta.env.DEV) {
        const isDevtoolsShortcut =
          e.key === "F12" || (mod && e.shiftKey && !e.altKey && keyLower === "i");
        if (isDevtoolsShortcut) {
          e.preventDefault();
          invokeToggleDevtools();
          return;
        }
      }

      // Smart Ctrl/Cmd+A: allow inside editable fields, scope to code blocks, block on chrome.
      if (mod && !e.shiftKey && !e.altKey && keyLower === "a") {
        if (findTextEditableTarget(e.target)) {
          return;
        }
        const selectionAnchor = window.getSelection()?.anchorNode ?? null;
        const codeContainer = findCodeContainer(e.target) ?? findCodeContainer(selectionAnchor);
        if (codeContainer) {
          e.preventDefault();
          selectElementContents(codeContainer);
          return;
        }
        e.preventDefault();
        return;
      }

      // Block browser function keys.
      if (BLOCKED_FUNCTION_KEYS.has(e.key) || (!import.meta.env.DEV && e.key === "F12")) {
        e.preventDefault();
        return;
      }

      // Block DevTools chords in production builds.
      if (!import.meta.env.DEV && mod && !e.shiftKey && e.altKey && isMac) {
        if (DEVTOOLS_SHIFT_KEYS.has(keyLower)) {
          e.preventDefault();
          return;
        }
      }
      if (!import.meta.env.DEV && mod && e.shiftKey && !e.altKey) {
        if (DEVTOOLS_SHIFT_KEYS.has(keyLower)) {
          e.preventDefault();
          return;
        }
      }

      // Block browser Ctrl/Cmd shortcuts.
      if (mod && !e.altKey) {
        if (BLOCKED_CTRL_KEYS.has(keyLower)) {
          e.preventDefault();
          return;
        }
        if (keyLower === "w" && !isMac) {
          e.preventDefault();
          return;
        }
        if (BLOCKED_ZOOM_KEYS.has(e.key)) {
          e.preventDefault();
          return;
        }
      }

      // Block Backspace browser-back navigation outside editable fields.
      if (e.key === "Backspace" && !findTextEditableTarget(e.target)) {
        e.preventDefault();
      }
    };

    const onWheel = (e: WheelEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.defaultPrevented) {
        e.preventDefault();
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 1) return;
      const el = toElement(e.target);
      if (el?.closest("a[href]")) return;
      e.preventDefault();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, []);
}
