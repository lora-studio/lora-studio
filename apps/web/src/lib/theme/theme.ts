import { useCallback, useEffect, useState } from "react";
import { readStoredString, UI_STORAGE_KEYS, writeStoredString } from "@/lib/app/ui-state";
import { isTauriRuntime } from "@/lib/runtime/backend-lifecycle";

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const MEDIA_QUERY = "(prefers-color-scheme: dark)";

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "dark";
  return window.matchMedia(MEDIA_QUERY).matches ? "dark" : "light";
}

function readStoredTheme(): ThemeMode {
  const stored = readStoredString(UI_STORAGE_KEYS.theme);
  if (stored === "light" || stored === "dark") {
    return stored;
  }
  return "system";
}

function applyThemeToDocument(theme: ThemeMode, systemTheme: ResolvedTheme): ResolvedTheme {
  const resolved: ResolvedTheme = theme === "system" ? systemTheme : theme;
  document.documentElement.classList.toggle("dark", resolved === "dark");

  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = theme === "system" ? "light dark" : theme;
  }
  return resolved;
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(() => readStoredTheme());
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => getSystemTheme());

  const resolvedTheme: ResolvedTheme = theme === "system" ? systemTheme : theme;

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    // Remove stored override when reverting to system default
    writeStoredString(UI_STORAGE_KEYS.theme, next === "system" ? null : next);
    writeStoredString(UI_STORAGE_KEYS.darkMode, null);
  }, []);

  useEffect(() => {
    applyThemeToDocument(theme, systemTheme);
    if (!isTauriRuntime()) return;
    let active = true;
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => {
        if (!active) return;
        return getCurrentWindow().setTheme(theme === "system" ? null : theme);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [theme, systemTheme]);

  useEffect(() => {
    const mq = window.matchMedia(MEDIA_QUERY);
    const handleMediaChange = (e: MediaQueryListEvent) => {
      setSystemTheme(e.matches ? "dark" : "light");
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === UI_STORAGE_KEYS.theme) {
        setThemeState(readStoredTheme());
      }
    };

    mq.addEventListener("change", handleMediaChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      mq.removeEventListener("change", handleMediaChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  return { theme, setTheme, resolvedTheme, systemTheme };
}
