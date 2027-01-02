import { cn } from "cn";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ActiveJobsDock } from "@/components/active-jobs/ActiveJobsDock";
import type { DatasetTaskAction } from "@/components/active-jobs/task-dock-helpers";
import { AppHeader } from "@/components/system/AppHeader";
import { AuthUnlockCard } from "@/components/system/AuthUnlockCard";
import { BackendStatusCard } from "@/components/system/BackendStatusCard";
import { CloseGuardDialog } from "@/components/system/CloseGuardDialog";
import { HardwareBar } from "@/components/system/HardwareBar";
import { TextContextMenu } from "@/components/system/TextContextMenu";
import { WindowResizeHandles } from "@/components/system/WindowResizeHandles";
import { SkeletonRegion } from "@/components/SkeletonRegion";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import type {
  SettingsScope,
  StorageSettingsTab,
  SystemSettingsTab,
} from "@/features/settings/SettingsModal";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import { useGlobalShortcuts } from "@/hooks/useGlobalShortcuts";
import { useRemoteServerStatus } from "@/hooks/useRemoteServerStatus";
import { useSystemTelemetry } from "@/hooks/useSystemTelemetry";
import { api, type DatasetSummary } from "@/lib/api";
import {
  PROJECT_SUMMARY_CHANGED_EVENT,
  type ProjectSummaryChangedDetail,
} from "@/lib/app/jobs-events";
import { CACHE_KEYS, clearQueryCache, fetchWithCache, setCachedValue } from "@/lib/app/query-cache";
import {
  hadInitialLegacySystemRoute,
  projectRoute,
  type ProjectStep,
  useStudioRoute,
} from "@/lib/app/router";
import { isHeadlessWebRuntime, useBackendLifecycle } from "@/lib/runtime/backend-lifecycle";
import { useTauriExternalLinks } from "@/lib/runtime/external-links";
import { useAppUpdater } from "@/lib/runtime/updater";
import { useWindowChrome } from "@/lib/runtime/window-chrome";
import { useTheme } from "@/lib/theme/theme";

const loadDatasetStudio = () => import("@/features/dataset/studio/DatasetStudio");
const loadTrainingStudio = () => import("@/features/training/studio/TrainingStudio");
const loadProjectExportView = () => import("@/features/project/ProjectExportView");

const DatasetStudio = lazy(() => loadDatasetStudio().then((m) => ({ default: m.DatasetStudio })));
const TrainingStudio = lazy(() =>
  loadTrainingStudio().then((m) => ({ default: m.TrainingStudio })),
);
const ProjectExportView = lazy(() =>
  loadProjectExportView().then((m) => ({ default: m.ProjectExportView })),
);
const SettingsModal = lazy(() =>
  import("@/features/settings/SettingsModal").then((m) => ({ default: m.SettingsModal })),
);
const SystemDiagnosticsDrawer = lazy(() =>
  import("@/features/dashboard/SystemDiagnosticsDrawer").then((m) => ({
    default: m.SystemDiagnosticsDrawer,
  })),
);
const DiagnosticReportDialog = lazy(() =>
  import("@/components/system/DiagnosticReportDialog").then((m) => ({
    default: m.DiagnosticReportDialog,
  })),
);

function WorkspaceFallback() {
  const showSkeleton = useDelayedPending(true, 120);
  if (!showSkeleton) {
    return <div className="h-full" />;
  }
  return (
    <SkeletonRegion label="Loading workspace..." className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b px-4">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-24 rounded-md" />
          <Skeleton className="h-7 w-24 rounded-md" />
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 gap-4 p-6 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <Skeleton key={idx} className="h-44 w-full rounded-xl" />
        ))}
      </div>
    </SkeletonRegion>
  );
}

export default function App() {
  useTauriExternalLinks();
  const { status: backendStatus, retry, unlock } = useBackendLifecycle();
  const { route, navigate } = useStudioRoute();
  const activeProjectId = route.view === "project" ? route.projectId : null;
  const activeStep = route.view === "project" ? route.step : null;
  const isDatasetViewport =
    route.view === "projects" || activeStep === "data" || activeStep === "health";
  const isTrainingViewport = activeStep === "train";
  const isExportViewport = activeStep === "export";

  const [activeProject, setActiveProject] = useState<DatasetSummary | null>(null);
  const [projects, setProjects] = useState<DatasetSummary[]>([]);
  const { theme, setTheme, resolvedTheme, systemTheme } = useTheme();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTarget, setSettingsTarget] = useState<{
    scope: SettingsScope;
    storageTab?: StorageSettingsTab;
    systemTab?: SystemSettingsTab;
  }>({ scope: "general" });
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [systemDrawerOpen, setSystemDrawerOpen] = useState<boolean>(() =>
    hadInitialLegacySystemRoute(),
  );
  const [diagnosticDialogOpen, setDiagnosticDialogOpen] = useState(false);
  const [datasetTaskAction, setDatasetTaskAction] = useState<DatasetTaskAction | null>(null);
  const [datasetVisited, setDatasetVisited] = useState(() => isDatasetViewport);
  const [trainingVisited, setTrainingVisited] = useState(() => isTrainingViewport);

  if (isDatasetViewport && !datasetVisited) {
    setDatasetVisited(true);
  }
  if (isTrainingViewport && !trainingVisited) {
    setTrainingVisited(true);
  }

  const mountedRef = useRef(true);
  const projectsSeqRef = useRef(0);
  const activeProjectSeqRef = useRef(0);
  const activeProjectIdRef = useRef(activeProjectId);

  useEffect(() => {
    activeProjectIdRef.current = activeProjectId;
  }, [activeProjectId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      projectsSeqRef.current += 1;
      activeProjectSeqRef.current += 1;
    };
  }, []);

  const currentProjectSummary =
    activeProject && activeProject.id === activeProjectId ? activeProject : null;

  const refreshActiveProject = useCallback(async (projectId: string) => {
    const seq = ++activeProjectSeqRef.current;
    try {
      const ds = await api.getDataset(projectId);
      if (
        mountedRef.current &&
        seq === activeProjectSeqRef.current &&
        activeProjectIdRef.current === projectId
      ) {
        setActiveProject(ds);
      }
    } catch {
      // handled via studio route validation
    }
  }, []);

  useEffect(() => {
    if (backendStatus.state !== "ready") {
      clearQueryCache();
      return;
    }
    let cancelled = false;
    const seq = ++projectsSeqRef.current;
    void api
      .listDatasets()
      .then((list) => {
        setCachedValue(CACHE_KEYS.datasets, list);
        if (!cancelled && mountedRef.current && seq === projectsSeqRef.current) {
          setProjects(list);
        }
      })
      .catch(() => {
        // ignore transient error
      });
    void fetchWithCache(CACHE_KEYS.trainingPresets, () => api.getTrainingPresets(), {
      staleMs: 15_000,
    }).catch(() => {});
    void fetchWithCache(CACHE_KEYS.hardwareCapabilities, () => api.getHardwareCapabilities(), {
      staleMs: 30_000,
    }).catch(() => {});
    void fetchWithCache(CACHE_KEYS.catalogStatus, () => api.getTrainingCatalogStatus(), {
      staleMs: 15_000,
    }).catch(() => {});
    return () => {
      cancelled = true;
      projectsSeqRef.current += 1;
    };
  }, [backendStatus.state, activeProjectId]);

  useEffect(() => {
    if (backendStatus.state !== "ready" || !activeProjectId) {
      return;
    }
    if (isDatasetViewport && activeProject?.id === activeProjectId) {
      return;
    }
    let cancelled = false;
    const seq = ++activeProjectSeqRef.current;
    void api
      .getDataset(activeProjectId)
      .then((ds) => {
        if (!cancelled && mountedRef.current && seq === activeProjectSeqRef.current) {
          setActiveProject(ds);
        }
      })
      .catch((err) => {
        if (cancelled || !mountedRef.current || seq !== activeProjectSeqRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("404") || /not found/i.test(msg)) {
          setActiveProject(null);
          navigate({ view: "projects" });
        }
      });
    return () => {
      cancelled = true;
      activeProjectSeqRef.current += 1;
    };
  }, [
    backendStatus.state,
    activeProjectId,
    isDatasetViewport,
    isTrainingViewport,
    isExportViewport,
    activeProject?.id,
    navigate,
  ]);

  useEffect(() => {
    if (backendStatus.state !== "ready") {
      return;
    }
    const handleProjectSummaryChanged = (event: Event) => {
      const detail = (event as CustomEvent<ProjectSummaryChangedDetail>).detail;
      const changedProjectId = detail?.projectId;
      const seq = ++projectsSeqRef.current;
      void fetchWithCache(CACHE_KEYS.datasets, () => api.listDatasets())
        .then((list) => {
          if (mountedRef.current && seq === projectsSeqRef.current) {
            setProjects(list);
          }
        })
        .catch(() => {
          // ignore transient error
        });
      if (activeProjectId && (!changedProjectId || changedProjectId === activeProjectId)) {
        void refreshActiveProject(activeProjectId);
      }
    };
    window.addEventListener(PROJECT_SUMMARY_CHANGED_EVENT, handleProjectSummaryChanged);
    return () => {
      window.removeEventListener(PROJECT_SUMMARY_CHANGED_EVENT, handleProjectSummaryChanged);
    };
  }, [backendStatus.state, activeProjectId, refreshActiveProject]);

  useEffect(() => {
    if (route.view === "projects") {
      document.title = "Projects — LoRA Studio";
    } else if (activeStep === "train") {
      document.title = currentProjectSummary
        ? `${currentProjectSummary.name} · Train — LoRA Studio`
        : "Training Studio — LoRA Studio";
    } else if (activeStep === "export") {
      document.title = currentProjectSummary
        ? `${currentProjectSummary.name} · Export — LoRA Studio`
        : "Test & Export — LoRA Studio";
    }
  }, [route.view, activeStep, currentProjectSummary]);

  const clearDatasetTaskAction = useCallback(() => {
    setDatasetTaskAction(null);
  }, []);

  const handleOpenDatasetTaskAction = useCallback((action: Omit<DatasetTaskAction, "nonce">) => {
    setDatasetTaskAction({ ...action, nonce: Date.now() });
  }, []);

  const handleOpenSystemDrawer = useCallback(() => {
    setSystemDrawerOpen(true);
  }, []);

  const openSettings = useCallback(
    (
      scope: SettingsScope = "general",
      options?: { storageTab?: StorageSettingsTab; systemTab?: SystemSettingsTab },
    ) => {
      setSettingsTarget({
        scope,
        storageTab: options?.storageTab,
        systemTab: options?.systemTab,
      });
      setSystemDrawerOpen(false);
      setSettingsOpen(true);
    },
    [],
  );

  const prefetchStep = useCallback(
    (step: ProjectStep) => {
      if (step === "data" || step === "health") {
        void loadDatasetStudio();
      } else if (step === "train") {
        void loadTrainingStudio();
        if (backendStatus.state === "ready") {
          void fetchWithCache(CACHE_KEYS.trainingPresets, () => api.getTrainingPresets(), {
            staleMs: 10_000,
          }).catch(() => {});
          void fetchWithCache(
            CACHE_KEYS.hardwareCapabilities,
            () => api.getHardwareCapabilities(),
            { staleMs: 30_000 },
          ).catch(() => {});
        }
      } else if (step === "export") {
        void loadProjectExportView();
      }
    },
    [backendStatus.state],
  );

  const prefetchSettings = useCallback(() => {
    void import("@/features/settings/SettingsModal");
    if (backendStatus.state !== "ready") return;
    void fetchWithCache(CACHE_KEYS.appSettings, () => api.getAppSettings(), {
      staleMs: 15_000,
    }).catch(() => {});
    void fetchWithCache(CACHE_KEYS.health, () => api.getHealth(), {
      staleMs: 15_000,
    }).catch(() => {});
  }, [backendStatus.state]);

  const updater = useAppUpdater({
    backendReady: backendStatus.state === "ready",
    onOpenUpdatesSettings: () => openSettings("system", { systemTab: "updates" }),
  });
  const headlessWeb = isHeadlessWebRuntime();
  const remoteStatus = useRemoteServerStatus(
    backendStatus.state === "ready" && !headlessWeb,
    settingsVersion,
  );
  const { systemInfo, fetchSystemInfo } = useSystemTelemetry(backendStatus.state === "ready");
  const windowChrome = useWindowChrome();
  const showLinuxWindowChrome =
    windowChrome.customTitlebar &&
    windowChrome.platform === "linux" &&
    !windowChrome.isMaximized &&
    !windowChrome.isFullscreen;
  useGlobalShortcuts(route, openSettings);

  const hasUpdateAvailable =
    updater.status === "available" || updater.status === "ready-to-restart";

  const handleTrainDataset = useCallback(
    (datasetId: string) => {
      navigate(projectRoute(datasetId, "train"));
    },
    [navigate],
  );

  return (
    <TooltipProvider>
      <div
        className={cn(
          "flex h-dvh flex-col overflow-hidden bg-background text-foreground",
          showLinuxWindowChrome && "ring-1 ring-inset ring-border",
        )}
      >
        <AppHeader
          route={route}
          currentProjectSummary={currentProjectSummary}
          projects={projects}
          backendStatus={backendStatus}
          systemInfo={systemInfo}
          systemDrawerOpen={systemDrawerOpen}
          hasUpdateAvailable={hasUpdateAvailable}
          availableUpdateVersion={updater.availableUpdate?.version}
          windowChrome={windowChrome}
          onNavigate={navigate}
          onToggleSystemDrawer={() => setSystemDrawerOpen((v) => !v)}
          onOpenSettings={openSettings}
          onPrefetchSettings={prefetchSettings}
          onPrefetchStep={prefetchStep}
        />

        {/* Main Workspace Viewport */}
        <main
          id="studio-main"
          tabIndex={-1}
          className="vt-studio-main relative min-h-0 flex-1 overflow-hidden outline-none"
        >
          {backendStatus.state === "auth_required" ? (
            <AuthUnlockCard message={backendStatus.message} onUnlock={unlock} />
          ) : backendStatus.state !== "ready" ? (
            <BackendStatusCard backendStatus={backendStatus} onRetry={() => void retry()} />
          ) : (
            <div className="h-full overflow-hidden">
              {datasetVisited && (
                <div className={isDatasetViewport ? "h-full overflow-hidden" : "hidden"}>
                  <Suspense fallback={<WorkspaceFallback />}>
                    <DatasetStudio
                      routeDatasetId={activeProjectId}
                      routeItemId={
                        activeStep === "data" && route.view === "project" ? route.itemId : null
                      }
                      routeStep={activeStep === "health" ? "health" : "data"}
                      isActiveTab={isDatasetViewport}
                      pendingTaskAction={datasetTaskAction}
                      onConsumeTaskAction={clearDatasetTaskAction}
                      onNavigateRoute={navigate}
                      onTrainDataset={handleTrainDataset}
                      onOpenSettings={(scope) => openSettings(scope ?? "huggingface")}
                      onActiveProjectChange={setActiveProject}
                      onProjectsChange={setProjects}
                    />
                  </Suspense>
                </div>
              )}
              {trainingVisited && activeProjectId && (
                <div className={isTrainingViewport ? "h-full overflow-hidden" : "hidden"}>
                  <Suspense fallback={<WorkspaceFallback />}>
                    <TrainingStudio
                      projectId={activeProjectId}
                      routeJobId={
                        activeStep === "train" && route.view === "project" ? route.jobId : null
                      }
                      isActiveTab={isTrainingViewport}
                      remoteStatus={remoteStatus}
                      onNavigateRoute={navigate}
                      onOpenSettings={openSettings}
                      settingsVersion={settingsVersion}
                    />
                  </Suspense>
                </div>
              )}
              {isExportViewport && activeProjectId && (
                <div className="h-full overflow-hidden">
                  <Suspense fallback={<WorkspaceFallback />}>
                    <ProjectExportView
                      key={activeProjectId}
                      projectId={activeProjectId}
                      project={currentProjectSummary}
                      onOpenTrainStep={(jobId) =>
                        navigate(projectRoute(activeProjectId, "train", { jobId }))
                      }
                      onProjectRefresh={() => void refreshActiveProject(activeProjectId)}
                    />
                  </Suspense>
                </div>
              )}
            </div>
          )}
        </main>

        {/* Persistent Live Hardware Status Bar */}
        <HardwareBar
          systemInfo={systemInfo}
          connected={backendStatus.state === "ready"}
          remoteStatus={remoteStatus}
          systemDrawerOpen={systemDrawerOpen}
          onOpenSystemDrawer={() => setSystemDrawerOpen((v) => !v)}
          onOpenRemoteSettings={() => openSettings("remote")}
        />
      </div>
      <Suspense fallback={null}>
        <SystemDiagnosticsDrawer
          open={systemDrawerOpen}
          onOpenChange={setSystemDrawerOpen}
          systemInfo={systemInfo}
          remoteStatus={remoteStatus}
          onRefresh={() => {
            void fetchSystemInfo();
            void remoteStatus.refresh();
          }}
          onOpenRemoteSettings={() => openSettings("remote")}
          onOpenStorageLocations={() => openSettings("storage", { storageTab: "locations" })}
          onOpenDiagnostics={() => setDiagnosticDialogOpen(true)}
        />
      </Suspense>
      {diagnosticDialogOpen && (
        <Suspense fallback={null}>
          <DiagnosticReportDialog
            open={diagnosticDialogOpen}
            onOpenChange={setDiagnosticDialogOpen}
          />
        </Suspense>
      )}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            initialScope={settingsTarget.scope}
            initialStorageTab={settingsTarget.storageTab}
            initialSystemTab={settingsTarget.systemTab}
            onClose={() => {
              setSettingsOpen(false);
              setSettingsVersion((v) => v + 1);
            }}
            theme={theme}
            systemTheme={systemTheme}
            onThemeChange={setTheme}
            updater={updater}
            backendStatus={backendStatus}
            systemInfo={systemInfo}
            onRestartBackend={retry}
          />
        </Suspense>
      )}
      <ActiveJobsDock
        connected={backendStatus.state === "ready"}
        onNavigateRoute={navigate}
        onOpenDatasetTaskAction={handleOpenDatasetTaskAction}
        onOpenSystemDrawer={handleOpenSystemDrawer}
      />
      <WindowResizeHandles
        enabled={showLinuxWindowChrome}
        onStartResize={(dir) => void windowChrome.startResizeDragging(dir)}
      />
      <CloseGuardDialog backendStatus={backendStatus} />
      <TextContextMenu />
      <Toaster theme={resolvedTheme} position="top-right" offset={{ top: 56, right: 16 }} />
    </TooltipProvider>
  );
}
