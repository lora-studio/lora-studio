import { CheckCircle2, Columns2, Maximize2, X } from "lucide-react";
import { HardwareFilterNotice } from "@/components/system/HardwareFilterNotice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatGroupLabel, resolveGroupOrder } from "@/features/dataset/shared/datasetModelOptions";
import { withCapabilityChip } from "@/features/dataset/shared/modelOptionHelpers";
import { ModelSelectItemContent, ModelSelectValue } from "@/features/dataset/shared/ModelOptionRow";
import {
  UPSCALE_GROUP_LABELS,
  UPSCALE_GROUP_ORDER,
} from "@/features/dataset/upscale/upscaleOptions";
import type {
  UpscaleModelId,
  useUpscaleSharedSettings,
} from "@/features/dataset/upscale/useUpscaleSharedSettings";
import {
  type WorkerDiagnosticReportRequest,
  WorkerEmptyTargetsNotice,
  WorkerJobProgressCard,
  WorkerModalFooter,
  WorkerRuntimeInstallAlert,
} from "@/features/dataset/shared/WorkerModalShared";
import { WorkerTaskPresets } from "@/features/dataset/shared/WorkerTaskPresets";
import type { WorkerJobStatus } from "@/hooks/useDatasetWorkerJob";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import type { RuntimeInstallStatus } from "@/lib/api";
import { getModalityTheme } from "@/lib/theme/modality-theme";

interface UpscaleBatchPaneProps {
  shared: ReturnType<typeof useUpscaleSharedSettings>;
  defaultThreshold: number;
  selectedIds: string[];
  onlyLowRes: boolean;
  onOnlyLowResChange: (value: boolean) => void;
  onlySelected: boolean;
  onOnlySelectedChange: (value: boolean) => void;
  targets: {
    scopeItems: { length: number };
    effectiveMinShortSide: number;
    matchingLowResCount: number;
    targetCount: number;
    recommendedScale: 2 | 3 | 4;
    noMatchingTargets: boolean;
    emptyMessage: string;
    canUpscaleAll: boolean;
  };
  jobStatus: WorkerJobStatus | null;
  onClearEmptyStatus: () => void;
  runtimeReady: boolean | null;
  installStatus: RuntimeInstallStatus | null;
  error: string | null;
  isStarting: boolean;
  handoffNotice: string | null;
  onDismissHandoffNotice: () => void;
  canCompare: boolean;
  onSwitchToCompare: () => void;
  onOpenSettings?: (scope?: SettingsScope) => void;
  onOpenDiagnosticReport?: (request: WorkerDiagnosticReportRequest) => void;
  onOpenHardwareReport?: (runId: string) => void;
  onInstallRuntime: () => void;
  onClose: () => void;
  onStart: () => void;
  onStop: () => void;
}

/**
 * Batch upscaling configuration pane inside the unified Dataset Upscaler modal.
 */
export function UpscaleBatchPane({
  shared,
  defaultThreshold,
  selectedIds,
  onlyLowRes,
  onOnlyLowResChange,
  onlySelected,
  onOnlySelectedChange,
  targets,
  jobStatus,
  onClearEmptyStatus,
  runtimeReady,
  installStatus,
  error,
  isStarting,
  handoffNotice,
  onDismissHandoffNotice,
  canCompare,
  onSwitchToCompare,
  onOpenSettings,
  onOpenDiagnosticReport,
  onOpenHardwareReport,
  onInstallRuntime,
  onClose,
  onStart,
  onStop,
}: UpscaleBatchPaneProps) {
  const imageTheme = getModalityTheme("image");
  const effectiveScale = shared.manualScale ?? targets.recommendedScale;
  const selectedModelCap = shared.modelCapMap.get(shared.effectiveModel);
  const selectedModelOption = shared.allModels.find((o) => o.value === shared.effectiveModel);

  const isRunning = jobStatus?.status === "running";
  const isEmptyJobStatus = jobStatus?.status === "completed" && jobStatus.total === 0;
  const isCompleted = jobStatus?.status === "completed" && jobStatus.total > 0;
  const isInstalling = installStatus?.status === "installing";
  const needsRuntime = shared.effectiveModel !== "lanczos" && runtimeReady === false;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <FieldGroup className="gap-4">
          {handoffNotice && (
            <Alert
              variant="success"
              className="flex items-start justify-between gap-2 px-3 py-2 text-xs"
            >
              <div className="flex min-w-0 items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-500" />
                <span className="leading-snug">{handoffNotice}</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Dismiss notice"
                onClick={onDismissHandoffNotice}
                className="shrink-0 opacity-70 hover:opacity-100"
              >
                <X className="size-3.5" />
              </Button>
            </Alert>
          )}

          <WorkerTaskPresets
            presets={shared.presets}
            activePresetId={shared.activePresetId}
            onSelect={shared.selectBatchPreset}
            disabled={isRunning}
            isModified={shared.isBatchPresetModified}
            saving={shared.savingPreset}
            onSaveActive={() =>
              shared.saveActivePreset({
                model: shared.effectiveModel,
                models: [shared.effectiveModel],
                preferredModels: [shared.effectiveModel],
                scale: shared.manualScale,
              })
            }
            onRevertActive={shared.revertBatchPreset}
            onSaveAsNew={(meta) =>
              shared.saveAsNewPreset(meta, {
                model: shared.effectiveModel,
                models: [shared.effectiveModel],
                preferredModels: [shared.effectiveModel],
                scale: shared.manualScale,
              })
            }
            onRenameActive={(meta) =>
              shared.renameActivePreset(meta, {
                model: shared.effectiveModel,
                models: [shared.effectiveModel],
                preferredModels: [shared.effectiveModel],
                scale: shared.manualScale,
              })
            }
            onResetActiveToDefault={shared.resetActivePreset}
            onDeleteActive={shared.deleteActivePreset}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Field className="sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldLabel htmlFor="upscale-model" className="text-xs text-muted-foreground">
                  Upscaler Engine
                </FieldLabel>
                <HardwareFilterNotice
                  variant="inline"
                  hardware={shared.capabilities?.hardware}
                  hideUnsupported={shared.hideUnsupported}
                  hiddenCount={shared.filteredModels.hiddenCount}
                  unsupportedCount={shared.filteredModels.unsupportedCount}
                  onOpenSettings={onOpenSettings}
                />
              </div>
              <Select
                value={shared.effectiveModel}
                onValueChange={(v) => {
                  if (v) {
                    shared.setManualModel(v as UpscaleModelId);
                  }
                }}
                disabled={
                  isRunning || (shared.hideUnsupported && shared.filteredModels.visible.length <= 1)
                }
              >
                <SelectTrigger id="upscale-model" className="w-full">
                  <SelectValue>
                    {selectedModelOption ? (
                      <ModelSelectValue
                        name={selectedModelOption.name}
                        chips={withCapabilityChip(
                          selectedModelOption.chips,
                          selectedModelCap,
                          "Slow on CPU",
                        )}
                      />
                    ) : (
                      shared.effectiveModel
                    )}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent
                  align="start"
                  className="w-auto min-w-(--anchor-width) max-w-[min(34rem,calc(100vw-2rem))]"
                >
                  {resolveGroupOrder(shared.filteredModels.visible, UPSCALE_GROUP_ORDER).map(
                    (group) => {
                      const groupItems = shared.filteredModels.visible.filter(
                        (o) => o.group === group,
                      );
                      if (groupItems.length === 0) return null;
                      return (
                        <SelectGroup key={group}>
                          <SelectLabel>{formatGroupLabel(group, UPSCALE_GROUP_LABELS)}</SelectLabel>
                          {groupItems.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              <ModelSelectItemContent
                                name={opt.name}
                                chips={withCapabilityChip(
                                  opt.chips,
                                  shared.modelCapMap.get(opt.value),
                                  "Slow on CPU",
                                )}
                              />
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      );
                    },
                  )}
                </SelectContent>
              </Select>
              {selectedModelOption?.description && (
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {selectedModelOption.description}
                </p>
              )}
              {selectedModelCap?.reason && (
                <p
                  className={`text-[11px] leading-snug ${
                    selectedModelCap.support === "unsupported"
                      ? "text-destructive"
                      : "text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {selectedModelCap.reason}
                </p>
              )}
            </Field>

            <Field>
              <FieldLabel htmlFor="upscale-scale" className="text-xs text-muted-foreground">
                Output Scale
              </FieldLabel>
              <Select
                value={String(effectiveScale)}
                onValueChange={(v) => {
                  if (v) {
                    const next = Number(v);
                    shared.setManualScale(next === targets.recommendedScale ? null : next);
                  }
                }}
                disabled={isRunning}
              >
                <SelectTrigger id="upscale-scale" className="w-full">
                  <SelectValue>
                    {effectiveScale}× Resolution{shared.manualScale === null ? " (Auto)" : ""}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="2">
                    2× Resolution{targets.recommendedScale === 2 ? " (Recommended)" : ""}
                  </SelectItem>
                  <SelectItem value="3">
                    3× Resolution{targets.recommendedScale === 3 ? " (Recommended)" : ""}
                  </SelectItem>
                  <SelectItem value="4">
                    4× Resolution{targets.recommendedScale === 4 ? " (Recommended)" : ""}
                  </SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel htmlFor="upscale-min" className="text-xs text-muted-foreground">
                Low-Res Threshold (px)
              </FieldLabel>
              <Input
                id="upscale-min"
                type="number"
                min={256}
                max={2048}
                step={64}
                value={shared.minShortSide}
                onChange={(e) => {
                  shared.setMinShortSide(Number(e.target.value) || defaultThreshold);
                  onClearEmptyStatus();
                }}
                disabled={isRunning || !onlyLowRes}
              />
            </Field>
          </div>

          <div className="flex flex-wrap gap-4">
            <Field orientation="horizontal" className="w-auto">
              <Checkbox
                id="upscale-lowres"
                checked={onlyLowRes}
                onCheckedChange={(c) => {
                  onOnlyLowResChange(c === true);
                  onClearEmptyStatus();
                }}
                disabled={isRunning}
              />
              <FieldLabel htmlFor="upscale-lowres" className="cursor-pointer text-xs font-normal">
                Only images below {targets.effectiveMinShortSide}px ({targets.matchingLowResCount}{" "}
                detected)
              </FieldLabel>
            </Field>
            {selectedIds.length > 0 && (
              <Field orientation="horizontal" className="w-auto">
                <Checkbox
                  id="upscale-selected"
                  checked={onlySelected}
                  onCheckedChange={(c) => {
                    onOnlySelectedChange(c === true);
                    onClearEmptyStatus();
                  }}
                  disabled={isRunning}
                />
                <FieldLabel
                  htmlFor="upscale-selected"
                  className="cursor-pointer text-xs font-normal"
                >
                  Only selected ({selectedIds.length})
                </FieldLabel>
              </Field>
            )}
          </div>

          <FieldDescription className="text-[11px]">
            AI models run tiled inference in an isolated subprocess so VRAM is freed immediately.
            Original files remain untouched and can be restored from Photo Editor.
          </FieldDescription>

          {canCompare && !isRunning && !handoffNotice && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/30 px-3 py-2">
              <div className="min-w-0 text-[11px] text-muted-foreground">
                Not sure which upscaler fits best? Preview &amp; compare models on 1 photo first.
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="shrink-0"
                onClick={onSwitchToCompare}
              >
                <Columns2 className="size-3" />
                Compare &amp; Preview
              </Button>
            </div>
          )}

          {needsRuntime && (
            <WorkerRuntimeInstallAlert
              title="AI Upscaler runtime (PyTorch + Spandrel) not installed yet"
              description={
                <p>
                  Install or update the isolated ML environment to enable GPU AI upscaling
                  (Real-ESRGAN / UltraSharp).
                </p>
              }
              installStatus={installStatus}
              isInstalling={isInstalling}
              onInstall={onInstallRuntime}
            />
          )}

          {!isRunning && targets.noMatchingTargets && (
            <WorkerEmptyTargetsNotice
              message={targets.emptyMessage}
              actionLabel={
                targets.canUpscaleAll
                  ? `Upscale all ${targets.scopeItems.length} image(s)`
                  : undefined
              }
              onAction={
                targets.canUpscaleAll
                  ? () => {
                      onOnlyLowResChange(false);
                      onClearEmptyStatus();
                    }
                  : undefined
              }
            />
          )}

          {jobStatus &&
            jobStatus.status !== "idle" &&
            !(isEmptyJobStatus && targets.noMatchingTargets) && (
              <WorkerJobProgressCard
                jobStatus={jobStatus}
                taskKind="upscale"
                runningIndicatorClass={imageTheme.progressIndicatorClass}
                onOpenDiagnosticReport={onOpenDiagnosticReport}
                onOpenHardwareReport={onOpenHardwareReport}
              />
            )}

          {error && (
            <Alert variant="destructive">
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          )}
        </FieldGroup>
      </div>

      <WorkerModalFooter
        className="mx-0 mb-0 shrink-0"
        isRunning={isRunning}
        isCompleted={isCompleted}
        isStarting={isStarting}
        startDisabled={isInstalling || needsRuntime || targets.noMatchingTargets}
        startIcon={<Maximize2 className="size-3.5" />}
        startLabel={
          targets.targetCount > 0 ? `Start Upscaling (${targets.targetCount})` : "Start Upscaling"
        }
        runAgainLabel={targets.targetCount > 0 ? `Run Again (${targets.targetCount})` : "Run Again"}
        stopLabel="Stop Upscaling"
        onClose={onClose}
        onStart={onStart}
        onStop={onStop}
      />
    </div>
  );
}
