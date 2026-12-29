import { cn } from "cn";
import { Activity, Settings } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ProjectHeaderBreadcrumb } from "@/features/project/ProjectHeaderBreadcrumb";
import { ProjectStepper, type ProjectStep } from "@/features/project/ProjectStepper";
import type {
  SettingsScope,
  StorageSettingsTab,
  SystemSettingsTab,
} from "@/features/settings/SettingsModal";
import type { DatasetSummary, SystemInfoResponse } from "@/lib/api";
import { projectRoute, type StudioRoute } from "@/lib/app/router";
import type { BackendLifecycleStatus } from "@/lib/runtime/backend-lifecycle";
import type { WindowChromeState } from "@/lib/runtime/window-chrome";
import { getGpuVendorTheme } from "@/lib/theme/gpu-theme";
import { WindowControls } from "./WindowControls";

interface AppHeaderProps {
  route: StudioRoute;
  currentProjectSummary: DatasetSummary | null;
  projects: DatasetSummary[];
  backendStatus: BackendLifecycleStatus;
  systemInfo: SystemInfoResponse | null;
  systemDrawerOpen: boolean;
  hasUpdateAvailable: boolean;
  availableUpdateVersion?: string;
  windowChrome?: WindowChromeState;
  onNavigate: (route: StudioRoute) => void;
  onToggleSystemDrawer: () => void;
  onOpenSettings: (
    scope?: SettingsScope,
    options?: { storageTab?: StorageSettingsTab; systemTab?: SystemSettingsTab },
  ) => void;
  onPrefetchSettings?: () => void;
  onPrefetchStep?: (step: ProjectStep) => void;
}

export function AppHeader({
  route,
  currentProjectSummary,
  projects,
  backendStatus,
  systemInfo,
  systemDrawerOpen,
  hasUpdateAvailable,
  availableUpdateVersion,
  windowChrome,
  onNavigate,
  onToggleSystemDrawer,
  onOpenSettings,
  onPrefetchSettings,
  onPrefetchStep,
}: AppHeaderProps) {
  const showCustomTitlebar = Boolean(windowChrome?.customTitlebar);
  const primaryGpu = systemInfo?.gpus?.[0] ?? null;
  const gpuTheme = getGpuVendorTheme(primaryGpu?.vendor);
  const tierLabel = systemInfo
    ? systemInfo.recommended_vram_tier.replace("_", " ").toUpperCase()
    : null;

  return (
    <header
      data-tauri-drag-region={showCustomTitlebar ? "deep" : undefined}
      className={cn(
        "vt-studio-header h-12 shrink-0 items-center gap-2 border-b border-border bg-card/80 backdrop-blur select-none sm:gap-3",
        showCustomTitlebar ? "pl-3 pr-0 sm:pl-4" : "px-3 sm:px-4",
        route.view === "project"
          ? "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
          : "flex justify-between",
      )}
    >
      <div
        className={cn(
          "flex min-w-0 items-center gap-2 sm:gap-2.5",
          route.view === "project" && "justify-self-start",
        )}
      >
        <button
          type="button"
          onClick={() => onNavigate({ view: "projects" })}
          className="flex shrink-0 cursor-pointer items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandMark className="size-7 shrink-0" />
          <span
            className={cn(
              "hidden text-sm font-semibold tracking-tight",
              route.view === "project"
                ? showCustomTitlebar
                  ? "xl:inline"
                  : "lg:inline"
                : "sm:inline",
            )}
          >
            LoRA Studio
          </span>
        </button>

        <span className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />

        <ProjectHeaderBreadcrumb
          activeProjectId={route.view === "project" ? route.projectId : null}
          activeProject={route.view === "project" ? currentProjectSummary : null}
          projects={projects}
          onBackToProjects={() => onNavigate({ view: "projects" })}
          onSelectProject={(id) =>
            onNavigate(projectRoute(id, route.view === "project" ? route.step : "data"))
          }
        />
      </div>

      {route.view === "project" && (
        <div
          data-tauri-drag-region={showCustomTitlebar ? "false" : undefined}
          className="justify-self-center"
        >
          <ProjectStepper
            activeStep={route.step}
            project={currentProjectSummary}
            onSelectStep={(step) => onNavigate(projectRoute(route.projectId, step))}
            onPrefetchStep={onPrefetchStep}
          />
        </div>
      )}

      <div
        className={cn(
          "flex shrink-0 items-center gap-1.5",
          showCustomTitlebar && "h-full",
          route.view === "project" && "justify-self-end",
        )}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <Badge
                variant="outline"
                className={cn(
                  "mr-0.5 hidden text-[10px] tracking-wide",
                  showCustomTitlebar && route.view === "project"
                    ? "xl:inline-flex"
                    : "sm:inline-flex",
                )}
              />
            }
          >
            {backendStatus.mode.toUpperCase()}
          </TooltipTrigger>
          <TooltipContent>Running in {backendStatus.mode} backend mode</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant={systemDrawerOpen ? "secondary" : "ghost"}
                size="icon-sm"
                className="relative"
                aria-label="Open System & Diagnostics"
                aria-expanded={systemDrawerOpen}
                onClick={onToggleSystemDrawer}
              />
            }
          >
            <Activity className="size-4" />
            <span
              className={cn(
                "absolute top-1.5 right-1.5 size-1.5 rounded-full ring-2 ring-card",
                backendStatus.state === "ready" && primaryGpu ? gpuTheme.dotClass : "bg-amber-500",
              )}
              aria-hidden="true"
            />
          </TooltipTrigger>
          <TooltipContent>
            {tierLabel ? `System & Diagnostics · Tier: ${tierLabel}` : "System & Diagnostics"}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="relative"
                aria-label="Open Studio Settings"
                onPointerEnter={onPrefetchSettings}
                onFocus={onPrefetchSettings}
                onClick={() =>
                  onOpenSettings(
                    hasUpdateAvailable ? "system" : "general",
                    hasUpdateAvailable ? { systemTab: "updates" } : undefined,
                  )
                }
              />
            }
          >
            <Settings className="size-4" />
            {hasUpdateAvailable && (
              <span
                className="absolute top-1 right-1 size-2 rounded-full bg-primary ring-2 ring-card"
                aria-hidden="true"
              />
            )}
          </TooltipTrigger>
          <TooltipContent>
            {hasUpdateAvailable && availableUpdateVersion
              ? `Studio Settings · Update v${availableUpdateVersion} available`
              : "Studio Settings (Ctrl/⌘ + ,)"}
          </TooltipContent>
        </Tooltip>
        {showCustomTitlebar && windowChrome && (
          <>
            <span className="ml-1 h-4 w-px shrink-0 bg-border/80" aria-hidden="true" />
            <WindowControls
              isMaximized={windowChrome.isMaximized}
              isFocused={windowChrome.isFocused}
              onMinimize={() => void windowChrome.minimize()}
              onToggleMaximize={() => void windowChrome.toggleMaximize()}
              onClose={() => void windowChrome.close()}
            />
          </>
        )}
      </div>
    </header>
  );
}
