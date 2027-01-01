import { AlertTriangle, CheckCircle2, Play, Square } from "lucide-react";
import { useMemo } from "react";
import { HardwareFilterNotice } from "@/components/system/HardwareFilterNotice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { formatGroupLabel, resolveGroupOrder } from "@/features/dataset/shared/datasetModelOptions";
import { withCapabilityChip } from "@/features/dataset/shared/modelOptionHelpers";
import { ModelChips } from "@/features/dataset/shared/ModelOptionRow";
import type { PresetMetaDraft } from "@/features/dataset/shared/PresetEditorDialog";
import { WorkerRuntimeInstallAlert } from "@/features/dataset/shared/WorkerModalShared";
import { WorkerTaskPresets } from "@/features/dataset/shared/WorkerTaskPresets";
import {
  getUpscaleModelOptions,
  type ItemUpscaleHealthEvaluation,
  UPSCALE_GROUP_LABELS,
  UPSCALE_GROUP_ORDER,
  type UpscaleTaskPreset,
  type UpscaleTaskPresetId,
} from "@/features/dataset/upscale/upscaleOptions";
import type { UpscaleModelId } from "@/features/dataset/upscale/useUpscaleSharedSettings";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import { filterOptionsByCapability } from "@/hooks/useHardwareCapabilities";
import type {
  HardwareCapabilitiesResponse,
  OptionCapability,
  RuntimeInstallStatus,
  UpscalePreviewCandidate,
  UpscalePreviewSessionStatus,
} from "@/lib/api";

interface UpscaleModelPickerPanelProps {
  capabilities: HardwareCapabilitiesResponse | null;
  hideUnsupported: boolean;
  presets: readonly UpscaleTaskPreset[];
  activePresetId: UpscaleTaskPresetId | null;
  onSelectPreset: (id: UpscaleTaskPresetId) => void;
  isPresetModified?: boolean;
  savingPreset?: boolean;
  onSaveActivePreset?: () => Promise<void> | void;
  onRevertActivePreset?: () => void;
  onSaveAsNewPreset?: (meta: PresetMetaDraft) => Promise<void> | void;
  onRenameActivePreset?: (meta: PresetMetaDraft) => Promise<void> | void;
  onResetActivePreset?: () => Promise<void> | void;
  onDeleteActivePreset?: () => Promise<void> | void;
  modelCapMap: Map<string, OptionCapability>;
  selectedModels: UpscaleModelId[];
  onToggleModel: (model: UpscaleModelId) => void;
  scale: number;
  recommendedScale: 2 | 3 | 4;
  isAutoScale: boolean;
  healthEval: ItemUpscaleHealthEvaluation;
  onScaleChange: (scale: number) => void;
  session: UpscalePreviewSessionStatus | null;
  runtimeReady: boolean | null;
  installStatus: RuntimeInstallStatus | null;
  error: string | null;
  onInstallRuntime: () => void;
  onOpenSettings?: (scope?: SettingsScope) => void;
  starting?: boolean;
  onStartPreview: () => void;
  onStopPreview: () => void;
}

function CandidateStatusBadge({ candidate }: { candidate: UpscalePreviewCandidate }) {
  if (candidate.status === "running") {
    return (
      <Badge
        variant="secondary"
        className="gap-1 text-[10px]"
        title={candidate.message ?? undefined}
      >
        <Spinner className="size-2.5" />
        Running
      </Badge>
    );
  }
  if (candidate.status === "completed") {
    const secs = candidate.elapsed_ms ? ` · ${(candidate.elapsed_ms / 1000).toFixed(1)}s` : "";
    return (
      <Badge className="border-emerald-500/40 bg-emerald-500/15 text-[10px] text-emerald-700 dark:text-emerald-300">
        {candidate.width}×{candidate.height}
        {secs}
      </Badge>
    );
  }
  if (candidate.status === "failed") {
    return (
      <Badge variant="destructive" className="text-[10px]" title={candidate.error ?? undefined}>
        Failed
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-[10px] capitalize text-muted-foreground">
      {candidate.status}
    </Badge>
  );
}

/**
 * Left configuration sidebar for Compare & Preview with editable presets,
 * auto-recommended health-check scale, and up to 4 upscaler model checkboxes.
 */
export function UpscaleModelPickerPanel({
  capabilities,
  hideUnsupported,
  presets,
  activePresetId,
  onSelectPreset,
  isPresetModified,
  savingPreset,
  onSaveActivePreset,
  onRevertActivePreset,
  onSaveAsNewPreset,
  onRenameActivePreset,
  onResetActivePreset,
  onDeleteActivePreset,
  modelCapMap,
  selectedModels,
  onToggleModel,
  scale,
  recommendedScale,
  isAutoScale,
  healthEval,
  onScaleChange,
  session,
  runtimeReady,
  installStatus,
  error,
  onInstallRuntime,
  onOpenSettings,
  starting = false,
  onStartPreview,
  onStopPreview,
}: UpscaleModelPickerPanelProps) {
  const allModels = useMemo(() => getUpscaleModelOptions(capabilities), [capabilities]);
  const filteredModels = useMemo(
    () => filterOptionsByCapability(allModels, modelCapMap, hideUnsupported),
    [allModels, hideUnsupported, modelCapMap],
  );

  const candidateByModel = useMemo(() => {
    const map = new Map<string, UpscalePreviewCandidate>();
    for (const cand of session?.candidates ?? []) {
      map.set(cand.model, cand);
    }
    return map;
  }, [session]);

  const isRunning = session?.status === "running";
  const isInstalling = installStatus?.status === "installing";
  const needsRuntime =
    runtimeReady === false && selectedModels.some((model) => model !== "lanczos");

  const candidates = session?.candidates ?? [];
  const totalCandidates = candidates.length;
  const doneCandidates = candidates.filter(
    (c) => c.status === "completed" || c.status === "failed" || c.status === "cancelled",
  ).length;
  const progressPct =
    totalCandidates > 0 ? Math.round((doneCandidates / totalCandidates) * 100) : 0;

  return (
    <aside className="flex w-80 shrink-0 flex-col border-r border-border bg-muted/20 lg:w-88">
      <div className="flex-1 space-y-3.5 overflow-y-auto p-3.5">
        <WorkerTaskPresets
          presets={presets}
          activePresetId={activePresetId}
          onSelect={onSelectPreset}
          disabled={isRunning}
          isModified={isPresetModified}
          saving={savingPreset}
          onSaveActive={onSaveActivePreset}
          onRevertActive={onRevertActivePreset}
          onSaveAsNew={onSaveAsNewPreset}
          onRenameActive={onRenameActivePreset}
          onResetActiveToDefault={onResetActivePreset}
          onDeleteActive={onDeleteActivePreset}
        />

        <Field className="gap-1.5">
          <FieldLabel htmlFor="upscale-compare-scale" className="text-xs text-muted-foreground">
            Output Scale
          </FieldLabel>
          <Select
            value={String(scale)}
            onValueChange={(val) => val && onScaleChange(Number(val))}
            disabled={isRunning}
          >
            <SelectTrigger id="upscale-compare-scale" className="w-full">
              <SelectValue>
                {scale}× Resolution{isAutoScale ? " (Auto)" : ""}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="2">
                2× Resolution{recommendedScale === 2 ? " (Recommended)" : ""}
              </SelectItem>
              <SelectItem value="3">
                3× Resolution{recommendedScale === 3 ? " (Recommended)" : ""}
              </SelectItem>
              <SelectItem value="4">
                4× Resolution{recommendedScale === 4 ? " (Recommended)" : ""}
              </SelectItem>
            </SelectContent>
          </Select>

          {healthEval.passesHealthCheck ? (
            <Alert
              variant="success"
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px]"
            >
              <CheckCircle2 className="size-3 shrink-0" />
              <span className="truncate tabular-nums">
                {healthEval.outWidth}×{healthEval.outHeight} · Passes health check (≥
                {healthEval.neededThreshold}px)
              </span>
            </Alert>
          ) : (
            <Alert
              variant="warning"
              className="flex items-center justify-between gap-1.5 rounded-md px-2 py-1 text-[11px]"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <AlertTriangle className="size-3 shrink-0" />
                <span className="truncate tabular-nums">
                  {healthEval.outWidth}×{healthEval.outHeight} · Below {healthEval.neededThreshold}
                  px
                </span>
              </div>
              {!isRunning && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-5 shrink-0 px-1.5 text-[10px]"
                  onClick={() => onScaleChange(recommendedScale)}
                >
                  Use {recommendedScale}×
                </Button>
              )}
            </Alert>
          )}
        </Field>

        {isRunning && session && (
          <div className="space-y-1.5 rounded-lg border border-primary/30 bg-primary/5 p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <Spinner className="size-3 text-primary" />
                Generating previews
              </span>
              <span className="tabular-nums text-muted-foreground">
                {doneCandidates} / {totalCandidates}
              </span>
            </div>
            <Progress value={progressPct} className="[&_[data-slot=progress-track]]:h-1.5" />
            {session.message && (
              <p className="truncate text-[10px] text-muted-foreground" title={session.message}>
                {session.message}
              </p>
            )}
          </div>
        )}

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">Upscaler Models</span>
            <div className="flex items-center gap-2">
              <HardwareFilterNotice
                variant="inline"
                hardware={capabilities?.hardware}
                hideUnsupported={hideUnsupported}
                hiddenCount={filteredModels.hiddenCount}
                unsupportedCount={filteredModels.unsupportedCount}
                onOpenSettings={onOpenSettings}
              />
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {selectedModels.length} / 4
              </span>
            </div>
          </div>

          {resolveGroupOrder(filteredModels.visible, UPSCALE_GROUP_ORDER).map((group) => {
            const groupItems = filteredModels.visible.filter((opt) => opt.group === group);
            if (groupItems.length === 0) return null;
            return (
              <div key={group} className="space-y-1.5">
                <div className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                  {formatGroupLabel(group, UPSCALE_GROUP_LABELS)}
                </div>
                <div className="space-y-1">
                  {groupItems.map((opt) => {
                    const checked = selectedModels.includes(opt.value);
                    const cap = modelCapMap.get(opt.value);
                    const cand = candidateByModel.get(opt.value);
                    const limitReached = !checked && selectedModels.length >= 4;
                    return (
                      <label
                        key={opt.value}
                        htmlFor={`upscale-pick-${opt.value}`}
                        className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 transition-colors ${
                          checked
                            ? "border-primary/50 bg-primary/5"
                            : "border-border/70 bg-background/60 hover:bg-muted/40"
                        } ${isRunning || limitReached ? "cursor-not-allowed opacity-70" : ""}`}
                      >
                        <Checkbox
                          id={`upscale-pick-${opt.value}`}
                          checked={checked}
                          disabled={isRunning || limitReached}
                          onCheckedChange={() => onToggleModel(opt.value)}
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="text-xs leading-snug font-semibold text-foreground">
                              {opt.name}
                            </span>
                            {cand && <CandidateStatusBadge candidate={cand} />}
                          </div>
                          <ModelChips
                            chips={withCapabilityChip(opt.chips, cap, "Slow on CPU")}
                            className="flex-wrap"
                          />
                          <p
                            title={opt.description}
                            className={`text-[11px] leading-snug text-muted-foreground ${
                              checked ? "" : "line-clamp-1"
                            }`}
                          >
                            {opt.description}
                          </p>
                          {cap?.reason && (
                            <p
                              className={`text-[10px] leading-snug ${
                                cap.support === "unsupported"
                                  ? "text-destructive"
                                  : "text-amber-600 dark:text-amber-400"
                              }`}
                            >
                              {cap.reason}
                            </p>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {needsRuntime && (
          <WorkerRuntimeInstallAlert
            title="AI Upscaler runtime (PyTorch + Spandrel) not installed"
            description={
              <p>
                Install the isolated ML environment to run GPU AI upscalers, or select Fast Lanczos
                only.
              </p>
            }
            installStatus={installStatus}
            isInstalling={isInstalling}
            onInstall={onInstallRuntime}
          />
        )}

        {error && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        )}
      </div>

      <div className="shrink-0 border-t border-border bg-background/70 p-3">
        {isRunning ? (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="w-full"
            onClick={onStopPreview}
          >
            <Square className="size-3.5" />
            Stop Generation
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            className="w-full"
            disabled={selectedModels.length === 0 || isInstalling || needsRuntime || starting}
            onClick={onStartPreview}
          >
            {starting ? <Spinner className="size-3.5" /> : <Play className="size-3.5" />}
            Generate Previews ({selectedModels.length})
          </Button>
        )}
      </div>
    </aside>
  );
}
