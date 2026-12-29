import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { isTauriRuntime } from "@/lib/runtime/backend-lifecycle";

export type DesktopPlatform = "windows" | "linux" | "macos" | "other" | "web";

export type WindowResizeDirection =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

interface WindowChromeInfo {
  platform: DesktopPlatform;
  customTitlebar: boolean;
}

export interface WindowChromeState {
  platform: DesktopPlatform;
  customTitlebar: boolean;
  isMaximized: boolean;
  isFullscreen: boolean;
  isFocused: boolean;
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<void>;
  close: () => Promise<void>;
  startResizeDragging: (direction: WindowResizeDirection) => Promise<void>;
}

function getInitialChromeInfo(): WindowChromeInfo {
  if (!isTauriRuntime()) {
    return { platform: "web", customTitlebar: false };
  }
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/Mac/i.test(ua)) {
    return { platform: "macos", customTitlebar: false };
  }
  if (/Linux/i.test(ua)) {
    return { platform: "linux", customTitlebar: true };
  }
  return { platform: "windows", customTitlebar: true };
}

export function useWindowChrome(): WindowChromeState {
  const [info, setInfo] = useState<WindowChromeInfo>(() => getInitialChromeInfo());
  const [isMaximized, setIsMaximized] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isFocused, setIsFocused] = useState(true);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (info.customTitlebar) {
      root.dataset.customTitlebar = "true";
    } else {
      delete root.dataset.customTitlebar;
    }
    return () => {
      delete root.dataset.customTitlebar;
    };
  }, [info.customTitlebar]);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let active = true;
    let syncSeq = 0;
    let unlistenResize: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;

    async function setup() {
      const [{ invoke }, { getCurrentWindow }] = await Promise.all([
        import("@tauri-apps/api/core"),
        import("@tauri-apps/api/window"),
      ]);
      if (!active) return;

      const appWindow = getCurrentWindow();

      const syncWindowState = async () => {
        const seq = ++syncSeq;
        try {
          const [maximized, fullscreen] = await Promise.all([
            appWindow.isMaximized(),
            appWindow.isFullscreen(),
          ]);
          if (active && seq === syncSeq) {
            setIsMaximized(maximized);
            setIsFullscreen(fullscreen);
          }
        } catch {
          // ignore transient window query errors
        }
      };

      const chromeInfo = await invoke<WindowChromeInfo>("get_window_chrome_info").catch(
        async () => {
          const decorated = await appWindow.isDecorated().catch(() => true);
          return {
            platform: getInitialChromeInfo().platform,
            customTitlebar: !decorated,
          };
        },
      );
      if (!active) return;
      setInfo(chromeInfo);

      const initialFocus = await appWindow.isFocused().catch(() => true);
      if (!active) return;
      setIsFocused(initialFocus);
      await syncWindowState();
      if (!active) return;

      const [stopResize, stopFocus] = await Promise.all([
        appWindow.onResized(() => {
          void syncWindowState();
        }),
        appWindow.onFocusChanged(({ payload }) => {
          if (active) {
            setIsFocused(payload);
          }
        }),
      ]);

      if (!active) {
        stopResize();
        stopFocus();
        return;
      }

      unlistenResize = stopResize;
      unlistenFocus = stopFocus;
    }

    void setup().catch(() => {});

    return () => {
      active = false;
      syncSeq += 1;
      unlistenResize?.();
      unlistenFocus?.();
    };
  }, []);

  const minimize = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().minimize();
    } catch {
      // ignore window action error
    }
  }, []);

  const toggleMaximize = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const appWindow = getCurrentWindow();
      await appWindow.toggleMaximize();
      const maximized = await appWindow.isMaximized();
      setIsMaximized(maximized);
    } catch {
      // ignore window action error
    }
  }, []);

  const close = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().close();
    } catch {
      // ignore window action error
    }
  }, []);

  const startResizeDragging = useCallback(async (direction: WindowResizeDirection) => {
    if (!isTauriRuntime()) return;
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().startResizeDragging(direction);
    } catch {
      // ignore resize drag error
    }
  }, []);

  return {
    platform: info.platform,
    customTitlebar: info.customTitlebar,
    isMaximized,
    isFullscreen,
    isFocused,
    minimize,
    toggleMaximize,
    close,
    startResizeDragging,
  };
}
