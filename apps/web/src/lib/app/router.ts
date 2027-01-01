import { useCallback, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { ProjectStep } from "@/features/project/ProjectStepper";

export type DatasetViewMode = "gallery" | "buckets";
export type { ProjectStep };

export interface NavigateOptions {
  replace?: boolean;
  transition?: boolean;
}

export type StudioRoute =
  | { view: "projects" }
  | {
      view: "project";
      projectId: string;
      step: ProjectStep;
      itemId: string | null;
      jobId: string | null;
    };

export function projectRoute(
  projectId: string,
  step: ProjectStep = "data",
  extra?: { itemId?: string | null; jobId?: string | null },
): Extract<StudioRoute, { view: "project" }> {
  return {
    view: "project",
    projectId,
    step,
    itemId: extra?.itemId ?? null,
    jobId: extra?.jobId ?? null,
  };
}

const initialLegacySystemRoute = (() => {
  if (typeof window === "undefined") return false;
  try {
    const cleaned = window.location.pathname.replace(/\/+$/, "").toLowerCase();
    const hash = window.location.hash.replace(/^#\/?/, "").trim().toLowerCase();
    return cleaned === "/system" || hash === "system";
  } catch {
    return false;
  }
})();

export function hadInitialLegacySystemRoute(): boolean {
  return initialLegacySystemRoute;
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function parseRoute(pathname: string): StudioRoute | null {
  const cleaned = pathname.replace(/\/+$/, "") || "/";
  if (cleaned === "/") return null;

  const segments = cleaned.slice(1).split("/").filter(Boolean);
  if (segments.length === 0) return null;

  const root = segments[0].toLowerCase();

  if (root === "projects") {
    const projectId = segments[1] ? safeDecode(segments[1]) : null;
    if (!projectId) return { view: "projects" };

    const stepSeg = segments[2]?.toLowerCase();
    if (!stepSeg || stepSeg === "data") {
      const sub = segments[3]?.toLowerCase();
      if ((sub === "photos" || sub === "items") && segments[4]) {
        return projectRoute(projectId, "data", { itemId: safeDecode(segments[4]) });
      }
      return projectRoute(projectId, "data");
    }
    if (stepSeg === "health" || stepSeg === "prepare" || stepSeg === "buckets") {
      return projectRoute(projectId, "health");
    }
    if (stepSeg === "train") {
      const jobId = segments[3] ? safeDecode(segments[3]) : null;
      return projectRoute(projectId, "train", { jobId });
    }
    if (stepSeg === "export") {
      return projectRoute(projectId, "export");
    }
    return projectRoute(projectId, "data");
  }

  // Legacy aliases
  if (root === "datasets") {
    const datasetId = segments[1] ? safeDecode(segments[1]) : null;
    if (!datasetId) return { view: "projects" };
    const sub = segments[2]?.toLowerCase();
    if (!sub) return projectRoute(datasetId, "data");
    if (sub === "buckets") return projectRoute(datasetId, "health");
    if (sub === "photos" || sub === "items") {
      const itemId = segments[3] ? safeDecode(segments[3]) : null;
      return projectRoute(datasetId, "data", { itemId });
    }
    return projectRoute(datasetId, "data", { itemId: safeDecode(segments[2]) });
  }

  if (root === "training") {
    return { view: "projects" };
  }

  return null;
}

function formatRoute(route: StudioRoute): string {
  if (route.view === "projects") {
    return "/projects";
  }
  const id = encodeURIComponent(route.projectId);
  if (route.step === "data") {
    return route.itemId
      ? `/projects/${id}/data/items/${encodeURIComponent(route.itemId)}`
      : `/projects/${id}/data`;
  }
  if (route.step === "health") {
    return `/projects/${id}/health`;
  }
  if (route.step === "train") {
    return route.jobId
      ? `/projects/${id}/train/${encodeURIComponent(route.jobId)}`
      : `/projects/${id}/train`;
  }
  return `/projects/${id}/export`;
}

function routesEqual(a: StudioRoute, b: StudioRoute): boolean {
  return formatRoute(a) === formatRoute(b);
}

function resolveInitialRoute(): StudioRoute {
  try {
    const fromPath = parseRoute(window.location.pathname);
    if (fromPath) {
      return fromPath;
    }
  } catch {
    // ignore location errors
  }
  return { view: "projects" };
}

type RouteListener = () => void;
const listeners = new Set<RouteListener>();
let currentRoute: StudioRoute = resolveInitialRoute();

function syncBrowserUrl(route: StudioRoute, replace: boolean): void {
  const targetPath = formatRoute(route);
  try {
    const currentPath = `${window.location.pathname}${window.location.hash}`;
    if (currentPath !== targetPath) {
      if (replace) {
        window.history.replaceState(null, "", targetPath);
      } else {
        window.history.pushState(null, "", targetPath);
      }
    }
  } catch {
    // ignore history errors in restricted environments
  }
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

const STEP_ORDER: Record<ProjectStep, number> = {
  data: 0,
  health: 1,
  train: 2,
  export: 3,
};

function resolveTransitionTypes(from: StudioRoute, to: StudioRoute): string[] {
  if (
    from.view === "project" &&
    to.view === "project" &&
    from.projectId === to.projectId &&
    from.step !== to.step
  ) {
    return STEP_ORDER[to.step] > STEP_ORDER[from.step] ? ["step-forward"] : ["step-backward"];
  }
  return ["route-fade"];
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function restoreFocusIfLost(): void {
  if (typeof document === "undefined") return;
  const active = document.activeElement;
  const isLost =
    !active ||
    active === document.body ||
    !active.isConnected ||
    (active instanceof Element && active.closest(".hidden") !== null);
  if (isLost) {
    document.getElementById("studio-main")?.focus({ preventScroll: true });
  }
}

function runRouteViewTransition(update: () => void, types: string[]): void {
  if (
    typeof document === "undefined" ||
    prefersReducedMotion() ||
    typeof document.startViewTransition !== "function"
  ) {
    update();
    queueMicrotask(restoreFocusIfLost);
    return;
  }

  let updated = false;
  const runUpdate = () => {
    if (updated) return;
    updated = true;
    flushSync(update);
  };

  try {
    const transition = document.startViewTransition({ update: runUpdate, types });
    void transition.ready.catch(() => {});
    void transition.finished.catch(() => {}).finally(restoreFocusIfLost);
  } catch {
    if (updated) {
      queueMicrotask(restoreFocusIfLost);
      return;
    }
    try {
      const transition = document.startViewTransition(runUpdate);
      void transition.ready.catch(() => {});
      void transition.finished.catch(() => {}).finally(restoreFocusIfLost);
    } catch {
      if (!updated) {
        update();
      }
      queueMicrotask(restoreFocusIfLost);
    }
  }
}

function navigateTo(route: StudioRoute, options?: NavigateOptions): void {
  const prevRoute = currentRoute;
  const replace = options?.replace ?? false;
  const changed = !routesEqual(prevRoute, route);
  syncBrowserUrl(route, replace);
  if (!changed) {
    currentRoute = route;
    return;
  }
  const shouldTransition = options?.transition ?? !replace;
  const commit = () => {
    currentRoute = route;
    notifyListeners();
  };
  if (!shouldTransition) {
    commit();
    return;
  }
  runRouteViewTransition(commit, resolveTransitionTypes(prevRoute, route));
}

// Normalize initial URL on module load (e.g. `/`, `/datasets`, `/system` -> `/projects`)
if (typeof window !== "undefined") {
  syncBrowserUrl(currentRoute, true);
  window.addEventListener("popstate", () => {
    const prevRoute = currentRoute;
    const parsed = parseRoute(window.location.pathname);
    const nextRoute = parsed ?? resolveInitialRoute();
    if (!parsed) {
      syncBrowserUrl(nextRoute, true);
    }
    if (!routesEqual(prevRoute, nextRoute)) {
      runRouteViewTransition(
        () => {
          currentRoute = nextRoute;
          notifyListeners();
        },
        resolveTransitionTypes(prevRoute, nextRoute),
      );
    } else {
      currentRoute = nextRoute;
    }
  });
}

function subscribeRoute(listener: RouteListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getRouteSnapshot(): StudioRoute {
  return currentRoute;
}

export function useStudioRoute() {
  const route = useSyncExternalStore(subscribeRoute, getRouteSnapshot, getRouteSnapshot);

  const navigate = useCallback((next: StudioRoute, options?: NavigateOptions) => {
    navigateTo(next, options);
  }, []);

  return { route, navigate };
}
