import { cn } from "cn";
import { Settings2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { prefetchDefaultDiagnosticReport } from "@/components/system/diagnostic-report-cache";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { ModelsSection } from "@/features/settings/ModelsSection";
import { StorageSettingsSection } from "@/features/settings/storage/StorageSettingsSection";
import {
  type AppSettingsResponse,
  api,
  type HealthResponse,
  type SystemInfoResponse,
} from "@/lib/api";
import { type BackendLifecycleStatus, isHeadlessWebRuntime } from "@/lib/runtime/backend-lifecycle";
import type { ResolvedTheme, ThemeMode } from "@/lib/theme/theme";
import type { AppUpdaterState } from "@/lib/runtime/updater";
import {
  CACHE_KEYS,
  fetchWithCache,
  getCachedValue,
  setCachedValue,
  subscribeCacheKey,
} from "@/lib/app/query-cache";
import { runDirectionalViewTransition } from "@/lib/app/view-transition";
import { GeneralSettingsSection } from "./sections/GeneralSettingsSection";
import { HuggingFaceSettingsSection } from "./sections/HuggingFaceSettingsSection";
import { RemoteServerSettingsSection } from "./sections/RemoteServerSettingsSection";
import {
  SETTINGS_SCOPES,
  type SettingsScope,
  type StorageSettingsTab,
  type SystemSettingsTab,
} from "./sections/settings-helpers";
import { SystemSettingsSection } from "./sections/SystemSettingsSection";
import { useHuggingFaceSettings } from "./sections/useHuggingFaceSettings";

export type { SettingsScope, StorageSettingsTab, SystemSettingsTab };

interface SettingsModalProps {
  open: boolean;
  initialScope?: SettingsScope;
  initialStorageTab?: StorageSettingsTab;
  initialSystemTab?: SystemSettingsTab;
  onClose: () => void;
  theme: ThemeMode;
  systemTheme: ResolvedTheme;
  onThemeChange: (theme: ThemeMode) => void;
  updater: AppUpdaterState;
  backendStatus: BackendLifecycleStatus;
  systemInfo: SystemInfoResponse | null;
  onRestartBackend: () => Promise<void>;
}

export function SettingsModal(props: SettingsModalProps) {
  if (!props.open) return null;
  const modalKey = `${props.initialScope ?? "general"}:${props.initialStorageTab ?? ""}:${props.initialSystemTab ?? ""}`;
  return <SettingsModalContent key={modalKey} {...props} />;
}

function SettingsModalContent({
  open,
  initialScope = "general",
  initialStorageTab,
  initialSystemTab,
  onClose,
  theme,
  systemTheme,
  onThemeChange,
  updater,
  backendStatus,
  systemInfo,
  onRestartBackend,
}: SettingsModalProps) {
  const [activeScope, setActiveScope] = useState<SettingsScope>(initialScope);
  const [modalBusy, setModalBusy] = useState(false);
  const [footerPortalTarget, setFooterPortalTarget] = useState<HTMLDivElement | null>(null);
  const [storageSubviewOpen, setStorageSubviewOpen] = useState(false);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);

  const handleStorageSubviewTransition = useCallback((open: boolean, apply: () => void) => {
    runDirectionalViewTransition(() => {
      setStorageSubviewOpen(open);
      apply();
      contentScrollRef.current?.scrollTo({ top: 0 });
    }, [open ? "settings-forward" : "settings-backward"]);
  }, []);

  const showStorageSubview = activeScope === "storage" && storageSubviewOpen;
  const [settings, setSettings] = useState<AppSettingsResponse | null>(
    () => getCachedValue<AppSettingsResponse>(CACHE_KEYS.appSettings) ?? null,
  );
  const [health, setHealth] = useState<HealthResponse | null>(
    () => getCachedValue<HealthResponse>(CACHE_KEYS.health) ?? null,
  );
  const [loading, setLoading] = useState(
    () => backendStatus.state === "ready" && !getCachedValue(CACHE_KEYS.appSettings),
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const handleSettingsChange = (updated: AppSettingsResponse) => {
    setCachedValue(CACHE_KEYS.appSettings, updated);
    setSettings(updated);
  };

  const hf = useHuggingFaceSettings({
    settings,
    onSettingsChange: handleSettingsChange,
  });
  const { syncFromSettings } = hf;

  const hasUpdateBadge = updater.status === "available" || updater.status === "ready-to-restart";
  const headlessWeb = isHeadlessWebRuntime();
  const scopeLabel = (scope: (typeof SETTINGS_SCOPES)[number]) =>
    scope.id === "remote" && headlessWeb ? "Remote Access" : scope.label;
  const currentScopeMeta =
    SETTINGS_SCOPES.find((item) => item.id === activeScope) ?? SETTINGS_SCOPES[0];
  const currentScopeTitle = scopeLabel(currentScopeMeta);
  const currentScopeDesc =
    currentScopeMeta.id === "remote" && headlessWeb
      ? "Issue access keys and pairing config for remote desktop clients"
      : currentScopeMeta.description;
  const backendReady = backendStatus.state === "ready";

  useEffect(() => {
    if (!backendReady) return;
    let active = true;
    const unsubscribe = subscribeCacheKey<AppSettingsResponse>(
      CACHE_KEYS.appSettings,
      (updated) => {
        if (!active) return;
        setSettings(updated);
        syncFromSettings(updated);
      },
    );
    Promise.all([
      fetchWithCache(CACHE_KEYS.appSettings, () => api.getAppSettings(), { staleMs: 5_000 }),
      fetchWithCache(CACHE_KEYS.health, () => api.getHealth(), { staleMs: 5_000 }).catch(
        () => getCachedValue<HealthResponse>(CACHE_KEYS.health) ?? null,
      ),
    ])
      .then(([data, healthData]) => {
        if (!active) return;
        setSettings(data);
        setHealth(healthData);
        syncFromSettings(data);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : "Failed to load settings");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [backendReady, syncFromSettings]);

  const prefetchScope = (scope: SettingsScope) => {
    if (!backendReady) return;
    if (scope === "models") {
      void fetchWithCache(CACHE_KEYS.modelStorage, () => api.getModelStorage(), {
        staleMs: 15_000,
      }).catch(() => {});
      void fetchWithCache(CACHE_KEYS.catalogStatus, () => api.getTrainingCatalogStatus(), {
        staleMs: 15_000,
      }).catch(() => {});
    } else if (scope === "storage") {
      void fetchWithCache(CACHE_KEYS.storageOverview, () => api.getStorageOverview(), {
        staleMs: 15_000,
      }).catch(() => {});
      void fetchWithCache(CACHE_KEYS.modelStorage, () => api.getModelStorage(), {
        staleMs: 15_000,
      }).catch(() => {});
    } else if (scope === "remote") {
      if (headlessWeb) {
        void fetchWithCache(CACHE_KEYS.hostAccess, () => api.getHostAccessStatus(), {
          staleMs: 15_000,
        }).catch(() => {});
      } else {
        void fetchWithCache(CACHE_KEYS.remoteConfig, () => api.getRemoteServerConfig(), {
          staleMs: 15_000,
        }).catch(() => {});
      }
    } else if (scope === "system") {
      prefetchDefaultDiagnosticReport();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && !modalBusy && onClose()}>
      <DialogContent
        showCloseButton={!modalBusy}
        className="flex h-[580px] max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        {/* Top Header */}
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-11">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <Settings2 className="size-4 text-primary" aria-hidden="true" />
            Studio Settings
          </DialogTitle>
          <DialogDescription className="text-xs">
            Manage appearance, models, storage, Hugging Face, remote GPU, and system settings.
          </DialogDescription>
        </DialogHeader>

        {/* Split Body: Left Scopes Navigation + Right Content */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            aria-label="Settings"
            className="flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/20 p-2 sm:w-44 sm:flex-col sm:overflow-x-visible sm:border-r sm:border-b-0"
          >
            {SETTINGS_SCOPES.map((scope) => {
              const Icon = scope.icon;
              const isActive = activeScope === scope.id;
              return (
                <button
                  key={scope.id}
                  type="button"
                  disabled={modalBusy}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => {
                    setStorageSubviewOpen(false);
                    setActiveScope(scope.id);
                  }}
                  onPointerEnter={() => prefetchScope(scope.id)}
                  onFocus={() => prefetchScope(scope.id)}
                  className={cn(
                    "flex shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                    isActive
                      ? "border-border/60 bg-accent text-accent-foreground shadow-2xs"
                      : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{scopeLabel(scope)}</span>
                  {scope.id === "system" && hasUpdateBadge && (
                    <span
                      className="ml-auto size-2 shrink-0 rounded-full bg-primary"
                      aria-label="Update available"
                    />
                  )}
                  {scope.id === "huggingface" && hf.hasUnsavedHfChanges && (
                    <span
                      className="ml-auto size-2 shrink-0 rounded-full bg-amber-500"
                      aria-label="Unsaved changes"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Scope Content Pane */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div
              ref={contentScrollRef}
              className="vt-settings-pane min-h-0 flex-1 overflow-y-auto px-5 py-4"
            >
              {!showStorageSubview && (
                <div className="mb-4">
                  <h3 className="text-sm font-semibold tracking-tight">{currentScopeTitle}</h3>
                  <p className="text-xs text-muted-foreground">{currentScopeDesc}</p>
                </div>
              )}

              {activeScope === "general" && (
                <GeneralSettingsSection
                  theme={theme}
                  systemTheme={systemTheme}
                  onThemeChange={onThemeChange}
                  backendReady={backendReady}
                  settings={settings}
                  onSettingsChange={handleSettingsChange}
                />
              )}

              {activeScope === "models" && <ModelsSection backendReady={backendReady} />}

              {activeScope === "storage" && (
                <StorageSettingsSection
                  backendReady={backendReady}
                  health={health}
                  settings={settings}
                  onSettingsChange={handleSettingsChange}
                  initialTab={initialStorageTab}
                  onBusyChange={setModalBusy}
                  footerPortalTarget={footerPortalTarget}
                  subviewOpen={showStorageSubview}
                  onSubviewTransition={handleStorageSubviewTransition}
                />
              )}

              {activeScope === "huggingface" && (
                <HuggingFaceSettingsSection
                  backendReady={backendReady}
                  loading={loading}
                  settings={settings}
                  error={loadError ?? hf.error}
                  hf={hf}
                />
              )}

              {activeScope === "remote" && (
                <RemoteServerSettingsSection backendReady={backendReady} systemInfo={systemInfo} />
              )}

              {activeScope === "system" && (
                <SystemSettingsSection
                  systemInfo={systemInfo}
                  backendStatus={backendStatus}
                  updater={updater}
                  settings={settings}
                  onSettingsChange={handleSettingsChange}
                  onRestartBackend={onRestartBackend}
                  initialTab={initialSystemTab}
                />
              )}
            </div>

            {/* Contextual Footer: Save bar for Hugging Face scope, portal slot for Storage move flow, Close button otherwise */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-muted/40 px-5 py-3">
              {(() => {
                return (
                  <>
                    <div
                      ref={setFooterPortalTarget}
                      className={cn(
                        "flex w-full items-center justify-between gap-2",
                        !showStorageSubview && "hidden",
                      )}
                    />
                    {!showStorageSubview &&
                      (activeScope === "huggingface" ? (
                        <>
                          <div className="text-[11px] text-muted-foreground">
                            {hf.hasUnsavedHfChanges
                              ? "You have unsaved Hugging Face changes."
                              : "All Hugging Face settings are saved."}
                          </div>
                          <div className="flex items-center gap-2">
                            {hf.hasUnsavedHfChanges && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={hf.saving || hf.validating}
                                onClick={hf.handleDiscardHfChanges}
                              >
                                Discard
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => void hf.handleSaveHfSettings()}
                              disabled={
                                loading ||
                                hf.saving ||
                                hf.validating ||
                                !hf.hasUnsavedHfChanges ||
                                Boolean(hf.tokenFormatError)
                              }
                            >
                              {(hf.saving || hf.validating) && <Spinner className="size-3.5" />}
                              {hf.validating ? "Verifying token..." : "Save Changes"}
                            </Button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-[11px] text-muted-foreground">
                            Changes in this section apply immediately.
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={modalBusy}
                            onClick={onClose}
                          >
                            Done
                          </Button>
                        </>
                      ))}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
