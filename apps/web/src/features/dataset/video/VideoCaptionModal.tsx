import { cn } from "cn";
import { Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { getModalityTheme } from "@/lib/theme/modality-theme";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import type { PresetMetaDraft } from "@/features/dataset/shared/PresetEditorDialog";
import {
  type WorkerDiagnosticReportRequest,
  WorkerEmptyTargetsNotice,
  WorkerJobProgressCard,
  WorkerModalFooter,
  WorkerRuntimeInstallAlert,
} from "@/features/dataset/shared/WorkerModalShared";
import {
  readDatasetWorkerPrefs,
  writeDatasetWorkerPrefs,
} from "@/features/dataset/shared/workerPrefsStorage";
import { filterWorkerScopeItems } from "@/features/dataset/shared/workerScopeHelpers";
import { WorkerTaskPresets } from "@/features/dataset/shared/WorkerTaskPresets";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import { useDatasetWorkerJob } from "@/hooks/useDatasetWorkerJob";
import { useHardwareCapabilities } from "@/hooks/useHardwareCapabilities";
import { useUserPresets } from "@/hooks/useUserPresets";
import { api, type DatasetItem, type KeyframeStrategy } from "@/lib/api";
import { VideoCaptionFineTuneFields } from "./VideoCaptionFineTuneFields";
import {
  mergeVideoCaptionPresets,
  resolveVideoCaptionCapabilities,
  VIDEO_CAPTION_PRESETS,
  type VideoCaptionModel,
  type VideoCaptionPreset,
  type VideoCaptionPresetId,
  type VideoCaptionQuant,
  type VideoCaptionStyle,
} from "./videoCaptionOptions";

const FRAME_COUNT_OPTIONS = [4, 6, 8] as const;

interface VideoCaptionModalProps {
  open: boolean;
  datasetId: string;
  items: DatasetItem[];
  defaultTriggerWord: string;
  selectedIds: string[];
  defaultOnlySelected?: boolean;
  onClose: () => void;
  onOpenSettings?: (scope?: SettingsScope) => void;
  onOpenDiagnosticReport?: (request: WorkerDiagnosticReportRequest) => void;
  onOpenHardwareReport?: (runId: string) => void;
  onItemUpdated: (item: DatasetItem) => void;
  onCompleted: () => void;
}

export function VideoCaptionModal({
  open,
  datasetId,
  items,
  defaultTriggerWord,
  selectedIds,
  defaultOnlySelected = false,
  onClose,
  onOpenSettings,
  onOpenDiagnosticReport,
  onOpenHardwareReport,
  onItemUpdated,
  onCompleted,
}: VideoCaptionModalProps) {
  const savedPrefs = useMemo(() => readDatasetWorkerPrefs(datasetId).videoCaption, [datasetId]);
  const [manualModel, setManualModel] = useState<VideoCaptionModel | null>(
    savedPrefs?.manualModel ?? null,
  );
  const [manualQuant, setManualQuant] = useState<VideoCaptionQuant | null>(
    savedPrefs?.manualQuant ?? null,
  );
  const [promptStyle, setPromptStyle] = useState<VideoCaptionStyle>(
    savedPrefs?.promptStyle ?? "detailed",
  );
  const [frameCount, setFrameCount] = useState(savedPrefs?.frameCount ?? 6);
  const [samplingStrategy, setSamplingStrategy] = useState<KeyframeStrategy>(
    savedPrefs?.samplingStrategy ?? "uniform",
  );
  const [useTrimRange, setUseTrimRange] = useState(savedPrefs?.useTrimRange ?? true);
  const [overwriteExisting, setOverwriteExisting] = useState(
    savedPrefs?.overwriteExisting ?? false,
  );
  const [ignoreTraits, setIgnoreTraits] = useState(savedPrefs?.ignoreTraits ?? "");
  const [customPrompt, setCustomPrompt] = useState(savedPrefs?.customPrompt ?? "");
  const [activePresetId, setActivePresetId] = useState<VideoCaptionPresetId | null>(
    savedPrefs?.activePresetId ?? null,
  );
  const [onlySelected, setOnlySelected] = useState(defaultOnlySelected && selectedIds.length > 0);
  const [fineTuneOverride, setFineTuneOverride] = useState<boolean | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  useEffect(() => {
    writeDatasetWorkerPrefs(datasetId, {
      videoCaption: {
        activePresetId,
        manualModel,
        manualQuant,
        promptStyle,
        frameCount,
        samplingStrategy,
        useTrimRange,
        ignoreTraits,
        customPrompt,
        overwriteExisting,
      },
    });
  }, [
    activePresetId,
    customPrompt,
    datasetId,
    frameCount,
    ignoreTraits,
    manualModel,
    manualQuant,
    overwriteExisting,
    promptStyle,
    samplingStrategy,
    useTrimRange,
  ]);

  const { capabilities, hideUnsupported } = useHardwareCapabilities(open);
  const userPresetsState = useUserPresets("video_caption", open);
  const presets = useMemo(
    () => mergeVideoCaptionPresets(userPresetsState.presets),
    [userPresetsState.presets],
  );
  const activePreset = useMemo(
    () => presets.find((p) => p.id === activePresetId) ?? null,
    [activePresetId, presets],
  );
  const fineTuneOpen = fineTuneOverride ?? !hideUnsupported;

  const resolved = useMemo(
    () =>
      resolveVideoCaptionCapabilities({
        capabilities,
        hideUnsupported,
        manualModel,
        manualQuant,
      }),
    [capabilities, hideUnsupported, manualModel, manualQuant],
  );

  const {
    jobStatus,
    setJobStatus,
    systemInfo,
    runtimeReady: vlmReady,
    installStatus,
    error,
    setError,
    handleInstallRuntime,
    handleStop,
  } = useDatasetWorkerJob({
    open,
    datasetId,
    streamPath: `/api/datasets/${datasetId}/video-caption/stream`,
    getStatus: api.getVideoCaptionStatus,
    stopJob: api.stopVideoCaption,
    isRuntimeReady: (sys) =>
      Boolean(sys.environment.torch_installed && sys.environment.transformers_installed),
    onItemUpdated,
    onCompleted,
    pollStatusOnStreamError: true,
  });

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setOnlySelected(defaultOnlySelected && selectedIds.length > 0);
      setFineTuneOverride(null);
      setError(null);
    }
  }

  const scopeItems = useMemo(
    () =>
      filterWorkerScopeItems(items, onlySelected, selectedIds).filter(
        (it) => it.media_type === "video",
      ),
    [items, onlySelected, selectedIds],
  );
  const targetCount = overwriteExisting
    ? scopeItems.length
    : scopeItems.filter((it) => !it.caption.trim()).length;
  const noMatchingTargets = items.length > 0 && targetCount === 0;

  const ffmpegAvailable = systemInfo ? Boolean(systemInfo.environment.ffmpeg_available) : null;
  const isRunning = jobStatus?.status === "running";
  const isCompleted = jobStatus?.status === "completed" && jobStatus.total > 0;
  const isInstalling = installStatus?.status === "installing";
  const needsRuntime = resolved.effectiveModel !== "heuristic" && vlmReady === false;
  const selectedModelOption = resolved.filteredModels.visible.find(
    (o) => o.value === resolved.effectiveModel,
  );
  const isPromptUnsupported =
    selectedModelOption?.driver === "florence2" ||
    Boolean(selectedModelOption?.offline) ||
    resolved.effectiveModel === "florence2" ||
    resolved.effectiveModel === "heuristic";

  const applyPresetValues = useCallback(
    (preset: VideoCaptionPreset) => {
      setPromptStyle(preset.promptStyle);
      setCustomPrompt(preset.customPrompt);
      if (preset.ignoreTraits !== undefined) setIgnoreTraits(preset.ignoreTraits);
      if (preset.frameCount !== undefined) setFrameCount(preset.frameCount);
      if (preset.samplingStrategy !== undefined) setSamplingStrategy(preset.samplingStrategy);
      if (preset.model && resolved.filteredModels.visible.some((o) => o.value === preset.model)) {
        setManualModel(preset.model);
        setManualQuant(preset.quantization ?? null);
      } else if (preset.quantization) {
        setManualQuant(preset.quantization);
      }
    },
    [resolved.filteredModels.visible],
  );

  const isPresetModified = useMemo(() => {
    if (!activePreset) return false;
    if (promptStyle !== activePreset.promptStyle) return true;
    if (customPrompt !== activePreset.customPrompt) return true;
    if (activePreset.model && resolved.effectiveModel !== activePreset.model) return true;
    if (activePreset.quantization && resolved.effectiveQuant !== activePreset.quantization) {
      return true;
    }
    if (activePreset.ignoreTraits !== undefined && ignoreTraits !== activePreset.ignoreTraits) {
      return true;
    }
    if (activePreset.frameCount !== undefined && frameCount !== activePreset.frameCount) {
      return true;
    }
    if (
      activePreset.samplingStrategy !== undefined &&
      samplingStrategy !== activePreset.samplingStrategy
    ) {
      return true;
    }
    return false;
  }, [
    activePreset,
    customPrompt,
    frameCount,
    ignoreTraits,
    promptStyle,
    resolved.effectiveModel,
    resolved.effectiveQuant,
    samplingStrategy,
  ]);

  const buildCurrentPresetConfig = () => ({
    model: resolved.effectiveModel,
    quantization: resolved.effectiveQuant,
    promptStyle,
    customPrompt,
    ignoreTraits,
    frameCount,
    samplingStrategy,
  });

  const handleSelectPreset = (id: VideoCaptionPresetId) => {
    if (activePresetId === id) {
      setActivePresetId(null);
      setCustomPrompt("");
      return;
    }
    const preset = presets.find((p) => p.id === id);
    if (!preset) return;
    setActivePresetId(id);
    applyPresetValues(preset);
  };

  const handleSaveActivePreset = async () => {
    if (!activePreset) return;
    const config = buildCurrentPresetConfig();
    if (activePreset.isCustom) {
      await userPresetsState.updatePreset("video_caption", activePreset.id, { config });
    } else {
      await userPresetsState.upsertPreset("video_caption", activePreset.id, {
        name: activePreset.label,
        description: activePreset.hint,
        is_builtin_override: true,
        config,
      });
    }
    toast.success(`Saved preset "${activePreset.label}"`);
  };

  const handleSaveAsNewPreset = async (meta: PresetMetaDraft) => {
    const created = await userPresetsState.createPreset("video_caption", {
      name: meta.name,
      description: meta.description,
      config: buildCurrentPresetConfig(),
    });
    setActivePresetId(created.id);
    toast.success(`Created preset "${created.name}"`);
  };

  const handleRenameActivePreset = async (meta: PresetMetaDraft) => {
    if (!activePreset) return;
    if (activePreset.isCustom || activePreset.isBuiltinOverride) {
      await userPresetsState.updatePreset("video_caption", activePreset.id, {
        name: meta.name,
        description: meta.description,
      });
    } else {
      await userPresetsState.upsertPreset("video_caption", activePreset.id, {
        name: meta.name,
        description: meta.description,
        is_builtin_override: true,
        config: buildCurrentPresetConfig(),
      });
    }
    toast.success(`Updated preset "${meta.name}"`);
  };

  const handleResetActivePreset = async () => {
    if (!activePreset?.isBuiltinOverride) return;
    const presetId = activePreset.id;
    const presetLabel = activePreset.label;
    await userPresetsState.deletePreset("video_caption", presetId);
    const builtinDefault = VIDEO_CAPTION_PRESETS.find((p) => p.id === presetId);
    if (builtinDefault) {
      setPromptStyle(builtinDefault.promptStyle);
      setCustomPrompt(builtinDefault.customPrompt);
      setIgnoreTraits(builtinDefault.ignoreTraits ?? "");
      setFrameCount(builtinDefault.frameCount ?? 6);
      setSamplingStrategy(builtinDefault.samplingStrategy ?? "uniform");
      setManualModel(builtinDefault.model ?? null);
      setManualQuant(builtinDefault.quantization ?? null);
    }
    toast.success(`Reset "${presetLabel}" to default`);
  };

  const handleDeleteActivePreset = async () => {
    if (!activePreset?.isCustom) return;
    await userPresetsState.deletePreset("video_caption", activePreset.id);
    setActivePresetId(null);
    toast.success(`Deleted preset "${activePreset.label}"`);
  };

  const handleStart = async () => {
    if (isStarting) return;
    setError(null);
    setIsStarting(true);
    try {
      const status = await api.startVideoCaption(datasetId, {
        model: resolved.effectiveModel,
        quantization: resolved.effectiveQuant,
        prompt_style: promptStyle,
        frame_count: frameCount,
        sampling_strategy: samplingStrategy,
        use_trim_range: useTrimRange,
        overwrite_existing: overwriteExisting,
        ignore_traits: ignoreTraits.trim() || undefined,
        custom_prompt: customPrompt.trim() || undefined,
        item_ids: onlySelected && selectedIds.length > 0 ? selectedIds : undefined,
      });
      setJobStatus(status);
      if (status.status === "running") {
        onClose();
      } else {
        onCompleted();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start video captioning");
    } finally {
      setIsStarting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles
              className={cn("size-4", getModalityTheme("video").iconClass)}
              aria-hidden="true"
            />
            Video Captioning Worker
          </DialogTitle>
          <DialogDescription>
            Samples ordered frames from each clip and captions subject, scene, and motion in an
            isolated subprocess.
          </DialogDescription>
        </DialogHeader>

        <FieldGroup className="gap-4">
          {ffmpegAvailable === false && (
            <Alert variant="destructive">
              <AlertTitle className="text-xs">FFmpeg is not available</AlertTitle>
              <AlertDescription className="text-xs">
                Install FFmpeg or repair backend dependencies to sample frames from video clips.
              </AlertDescription>
            </Alert>
          )}

          <WorkerTaskPresets
            presets={presets}
            activePresetId={activePresetId}
            onSelect={handleSelectPreset}
            disabled={isRunning}
            isModified={isPresetModified}
            saving={userPresetsState.saving}
            onSaveActive={handleSaveActivePreset}
            onRevertActive={() => activePreset && applyPresetValues(activePreset)}
            onSaveAsNew={handleSaveAsNewPreset}
            onRenameActive={handleRenameActivePreset}
            onResetActiveToDefault={handleResetActivePreset}
            onDeleteActive={handleDeleteActivePreset}
          />

          <FieldDescription className="rounded-md border border-border/70 bg-muted/30 px-2.5 py-2 text-[11px] leading-snug">
            {defaultTriggerWord.trim() ? (
              <>
                Project trigger{" "}
                <code className="rounded bg-muted px-1 py-0.5 text-[11px] font-medium">
                  {defaultTriggerWord.trim()}
                </code>{" "}
                is applied automatically on training &amp; export — captions stay clean.
              </>
            ) : (
              "Captions stay clean without a hardcoded trigger prefix. You can set a trigger word anytime in Project Settings."
            )}
          </FieldDescription>

          <Field>
            <FieldLabel>Frames per Clip</FieldLabel>
            <div className="flex items-center gap-1.5">
              {FRAME_COUNT_OPTIONS.map((cnt) => (
                <Button
                  key={cnt}
                  type="button"
                  size="sm"
                  variant={frameCount === cnt ? "default" : "outline"}
                  disabled={isRunning}
                  onClick={() => setFrameCount(cnt)}
                  className="flex-1 tabular-nums"
                >
                  {cnt} frames
                </Button>
              ))}
            </div>
          </Field>

          <Field>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor="vcap-prompt" className="text-xs text-muted-foreground">
                VLM Prompt
              </FieldLabel>
              {customPrompt.trim() ? (
                <span className="text-[10px] font-medium text-primary">Custom / Preset</span>
              ) : (
                <span className="text-[10px] text-muted-foreground">Default style prompt</span>
              )}
            </div>
            <Textarea
              id="vcap-prompt"
              rows={3}
              value={customPrompt}
              disabled={isRunning || isPromptUnsupported}
              placeholder="Leave blank to use the default prompt for the selected Caption Style, or pick a preset above to prefill and customize."
              className="min-h-16 text-xs leading-relaxed"
              onChange={(e) => setCustomPrompt(e.target.value)}
            />
            {isPromptUnsupported && (
              <FieldDescription className="text-[11px] leading-snug">
                Custom VLM prompts apply to LLM-based models (Qwen2.5-VL). Florence-2 and Local
                Heuristic use built-in caption tasks.
              </FieldDescription>
            )}
          </Field>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <Checkbox
                checked={overwriteExisting}
                disabled={isRunning}
                onCheckedChange={(checked) => setOverwriteExisting(checked === true)}
              />
              <span>Overwrite existing captions</span>
            </label>
            {selectedIds.length > 0 && (
              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <Checkbox
                  checked={onlySelected}
                  disabled={isRunning}
                  onCheckedChange={(checked) => setOnlySelected(checked === true)}
                />
                <span>Only selected clips ({selectedIds.length})</span>
              </label>
            )}
          </div>

          <VideoCaptionFineTuneFields
            open={fineTuneOpen}
            onOpenChange={setFineTuneOverride}
            isRunning={isRunning}
            hardware={capabilities?.hardware}
            hideUnsupported={hideUnsupported}
            totalHiddenCount={resolved.totalHiddenCount}
            totalUnsupportedCount={resolved.totalUnsupportedCount}
            onOpenSettings={onOpenSettings}
            effectiveModel={resolved.effectiveModel}
            effectiveQuant={resolved.effectiveQuant}
            visibleModels={resolved.filteredModels.visible}
            visibleQuants={resolved.filteredQuants.visible}
            showQuantField={resolved.showQuantField}
            promptStyle={promptStyle}
            samplingStrategy={samplingStrategy}
            ignoreTraits={ignoreTraits}
            useTrimRange={useTrimRange}
            onModelChange={(model) => {
              setManualModel(model);
              setManualQuant(null);
            }}
            onQuantChange={setManualQuant}
            onPromptStyleChange={setPromptStyle}
            onSamplingStrategyChange={setSamplingStrategy}
            onIgnoreTraitsChange={setIgnoreTraits}
            onUseTrimRangeChange={setUseTrimRange}
          />

          {needsRuntime && (
            <WorkerRuntimeInstallAlert
              title="PyTorch GPU + Transformers runtime not installed yet"
              description={
                <p>
                  Install the isolated Python 3.12 ML environment to run multi-frame GPU video
                  captioning, or switch to Local Heuristic for offline testing.
                </p>
              }
              installStatus={installStatus}
              isInstalling={isInstalling}
              installButtonLabel="Install VLM Runtime (PyTorch + VLM)"
              installingButtonLabel="Installing PyTorch + VLM..."
              onInstall={() => void handleInstallRuntime("Failed to start VLM runtime install")}
            />
          )}

          {!isRunning && noMatchingTargets && (
            <WorkerEmptyTargetsNotice
              message={
                scopeItems.length === 0
                  ? "No active video clips in the current selection."
                  : `All ${scopeItems.length} ${onlySelected ? "selected" : "active"} clip(s) already have captions.`
              }
              actionLabel={
                scopeItems.length > 0 && !overwriteExisting ? "Overwrite existing" : undefined
              }
              onAction={
                scopeItems.length > 0 && !overwriteExisting
                  ? () => setOverwriteExisting(true)
                  : undefined
              }
            />
          )}

          {jobStatus && jobStatus.status !== "idle" && (
            <WorkerJobProgressCard
              jobStatus={jobStatus}
              taskKind="video_caption"
              runningIndicatorClass={getModalityTheme("video").progressIndicatorClass}
              onOpenSettings={onOpenSettings ? () => onOpenSettings("huggingface") : undefined}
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

        <WorkerModalFooter
          isRunning={isRunning}
          isCompleted={isCompleted}
          isStarting={isStarting}
          startDisabled={
            ffmpegAvailable === false || isInstalling || needsRuntime || noMatchingTargets
          }
          startIcon={<Sparkles className="size-3.5" />}
          startLabel={targetCount > 0 ? `Caption Clips (${targetCount})` : "Caption Clips"}
          runAgainLabel={targetCount > 0 ? `Run Again (${targetCount})` : "Run Again"}
          stopLabel="Stop & Release VRAM"
          onClose={onClose}
          onStart={() => void handleStart()}
          onStop={() => void handleStop()}
        />
      </DialogContent>
    </Dialog>
  );
}
