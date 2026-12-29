import { cn } from "cn";
import { Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { QualitySpeedControl } from "@/components/QualitySpeedControl";
import { HardwareFilterNotice } from "@/components/system/HardwareFilterNotice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { persistMissingProjectTrigger } from "@/features/dataset/shared/persistProjectTrigger";
import {
  type WorkerDiagnosticReportRequest,
  WorkerEmptyTargetsNotice,
  WorkerJobProgressCard,
  WorkerModalFooter,
  WorkerRuntimeInstallAlert,
} from "@/features/dataset/shared/WorkerModalShared";
import { filterWorkerScopeItems } from "@/features/dataset/shared/workerScopeHelpers";
import { WorkerTaskPresets } from "@/features/dataset/shared/WorkerTaskPresets";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import { useDatasetWorkerJob } from "@/hooks/useDatasetWorkerJob";
import { api, type DatasetItem } from "@/lib/api";
import { getModalityTheme } from "@/lib/theme/modality-theme";
import { AutotagFormFields } from "./AutotagFormFields";
import { AUTOTAG_TASK_PRESETS } from "./autotagOptions";
import { useAutotagSettings } from "./useAutotagSettings";

interface AutotagModalProps {
  open: boolean;
  datasetId: string;
  items?: DatasetItem[];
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

export function AutotagModal({
  open,
  datasetId,
  items = [],
  defaultTriggerWord,
  selectedIds,
  defaultOnlySelected = false,
  onClose,
  onOpenSettings,
  onOpenDiagnosticReport,
  onOpenHardwareReport,
  onItemUpdated,
  onCompleted,
}: AutotagModalProps) {
  const settings = useAutotagSettings(datasetId, open);
  const { capabilities, hideUnsupported, resolved } = settings;

  const [triggerWord, setTriggerWord] = useState(defaultTriggerWord);
  const [onlySelected, setOnlySelected] = useState(defaultOnlySelected && selectedIds.length > 0);
  const [fineTuneOverride, setFineTuneOverride] = useState<boolean | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  const fineTuneOpen = fineTuneOverride ?? !hideUnsupported;

  const {
    jobStatus,
    setJobStatus,
    runtimeReady: vlmReady,
    installStatus,
    error,
    setError,
    handleInstallRuntime,
    handleStop,
  } = useDatasetWorkerJob({
    open,
    datasetId,
    streamPath: `/api/datasets/${datasetId}/autotag/stream`,
    getStatus: api.getAutotagStatus,
    stopJob: api.stopAutotag,
    isRuntimeReady: (sys) =>
      Boolean(sys.environment.torch_installed && sys.environment.transformers_installed),
    onItemUpdated,
    onCompleted,
    pollStatusOnStreamError: true,
  });

  const [prevOpen, setPrevOpen] = useState(open);
  const [prevDefaultTriggerWord, setPrevDefaultTriggerWord] = useState(defaultTriggerWord);
  if (open !== prevOpen || defaultTriggerWord !== prevDefaultTriggerWord) {
    setPrevOpen(open);
    setPrevDefaultTriggerWord(defaultTriggerWord);
    if (open) {
      setOnlySelected(defaultOnlySelected && selectedIds.length > 0);
      setTriggerWord(defaultTriggerWord);
      setFineTuneOverride(null);
      setError(null);
    }
  }

  const clearEmptyStatus = () => {
    setJobStatus((prev) => (prev?.status === "completed" && prev.total === 0 ? null : prev));
  };

  const scopeItems = useMemo(
    () => filterWorkerScopeItems(items, onlySelected, selectedIds),
    [items, onlySelected, selectedIds],
  );

  const targetCount = settings.overwriteExisting
    ? scopeItems.length
    : scopeItems.filter((it) => !it.caption.trim()).length;
  const noMatchingTargets = items.length > 0 && targetCount === 0;

  const handleStart = async () => {
    if (isStarting) return;
    setError(null);
    setIsStarting(true);
    try {
      const status = await api.startAutotag(datasetId, {
        model: resolved.effectiveModel,
        quantization: resolved.effectiveQuant,
        prompt_style: settings.promptStyle,
        overwrite_existing: settings.overwriteExisting,
        trigger_word: triggerWord,
        clean_vlm_filler: settings.cleanVlmFiller,
        ignore_traits: settings.ignoreTraits.trim() || undefined,
        custom_prompt: resolved.isWd14 ? undefined : settings.customPrompt.trim() || undefined,
        item_ids: onlySelected && selectedIds.length > 0 ? selectedIds : undefined,
        wd14_general_threshold: settings.wd14GeneralThreshold,
        wd14_character_threshold: settings.wd14CharacterThreshold,
        wd14_replace_underscores: settings.wd14ReplaceUnderscores,
        wd14_include_character_tags: settings.wd14IncludeCharacterTags,
        wd14_include_rating_tags: settings.wd14IncludeRatingTags,
      });
      setJobStatus(status);
      await persistMissingProjectTrigger(datasetId, defaultTriggerWord, triggerWord);
      if (status.status === "running") {
        onClose();
      } else {
        onCompleted();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start auto-tagging");
    } finally {
      setIsStarting(false);
    }
  };

  const imageTheme = getModalityTheme("image");
  const isRunning = jobStatus?.status === "running";
  const isEmptyJobStatus = jobStatus?.status === "completed" && jobStatus.total === 0;
  const isCompleted = jobStatus?.status === "completed" && jobStatus.total > 0;
  const isInstalling = installStatus?.status === "installing";
  const needsRuntime = resolved.effectiveModel !== "heuristic" && vlmReady === false;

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
            <Sparkles className={cn("size-4", imageTheme.iconClass)} aria-hidden="true" />
            VLM Auto-Tagging Worker
          </DialogTitle>
          <DialogDescription>
            Runs in an isolated Python subprocess so 100% of GPU VRAM is freed immediately when
            done.
          </DialogDescription>
        </DialogHeader>

        <FieldGroup className="gap-4">
          {hideUnsupported && (
            <QualitySpeedControl
              compact
              value={settings.qualityTier}
              onChange={settings.handleTierChange}
              description={resolved.activeProfile?.description}
              hardware={capabilities?.hardware}
              disabled={isRunning}
            />
          )}

          <WorkerTaskPresets
            presets={AUTOTAG_TASK_PRESETS}
            activePresetId={settings.activePresetId}
            onSelect={settings.handleSelectTaskPreset}
            disabled={isRunning}
          />

          <AutotagFormFields
            isRunning={isRunning}
            hideUnsupported={hideUnsupported}
            showQuantField={resolved.showQuantField}
            isWd14={resolved.isWd14}
            fineTuneOpen={fineTuneOpen}
            onFineTuneOpenChange={setFineTuneOverride}
            hasVlmOption={settings.hasVlmOption}
            hasBooruOption={settings.hasBooruOption}
            onModeChange={settings.handleModeChange}
            filterNotice={
              <HardwareFilterNotice
                variant="inline"
                hardware={capabilities?.hardware}
                hideUnsupported={hideUnsupported}
                hiddenCount={resolved.totalHiddenCount}
                unsupportedCount={resolved.totalUnsupportedCount}
                onOpenSettings={onOpenSettings}
              />
            }
            effectiveModel={resolved.effectiveModel}
            effectiveQuant={resolved.effectiveQuant}
            visibleModels={resolved.filteredModels.visible}
            visibleQuants={resolved.filteredQuants.visible}
            modelCapMap={resolved.modelCapMap}
            quantCapMap={resolved.quantCapMap}
            selectedModelCap={resolved.selectedModelCap}
            selectedQuantCap={resolved.selectedQuantCap}
            promptStyle={settings.promptStyle}
            triggerWord={triggerWord}
            projectHasTrigger={Boolean(defaultTriggerWord.trim())}
            ignoreTraits={settings.ignoreTraits}
            customPrompt={settings.customPrompt}
            cleanVlmFiller={settings.cleanVlmFiller}
            overwriteExisting={settings.overwriteExisting}
            onlySelected={onlySelected}
            selectedCount={selectedIds.length}
            wd14GeneralThreshold={settings.wd14GeneralThreshold}
            wd14CharacterThreshold={settings.wd14CharacterThreshold}
            wd14ReplaceUnderscores={settings.wd14ReplaceUnderscores}
            wd14IncludeCharacterTags={settings.wd14IncludeCharacterTags}
            wd14IncludeRatingTags={settings.wd14IncludeRatingTags}
            onModelChange={(model) => {
              settings.setManualModel(model);
              settings.setManualQuant(null);
            }}
            onQuantChange={settings.setManualQuant}
            onPromptStyleChange={settings.setPromptStyle}
            onTriggerWordChange={setTriggerWord}
            onIgnoreTraitsChange={settings.setIgnoreTraits}
            onCustomPromptChange={(value) => {
              settings.setCustomPrompt(value);
              settings.setActivePresetId(null);
            }}
            onCleanVlmFillerChange={settings.setCleanVlmFiller}
            onOverwriteExistingChange={(next) => {
              settings.setOverwriteExisting(next);
              clearEmptyStatus();
            }}
            onOnlySelectedChange={(next) => {
              setOnlySelected(next);
              clearEmptyStatus();
            }}
            onWd14GeneralThresholdChange={settings.setWd14GeneralThreshold}
            onWd14CharacterThresholdChange={settings.setWd14CharacterThreshold}
            onWd14ReplaceUnderscoresChange={settings.setWd14ReplaceUnderscores}
            onWd14IncludeCharacterTagsChange={settings.setWd14IncludeCharacterTags}
            onWd14IncludeRatingTagsChange={settings.setWd14IncludeRatingTags}
          />

          {needsRuntime && (
            <WorkerRuntimeInstallAlert
              title="PyTorch GPU + Transformers runtime not installed yet"
              description={
                <p>
                  Install an isolated Python 3.12 ML environment (PyTorch CUDA/ROCm, Transformers,
                  VLM helpers) via <code>uv</code> to run GPU VLM captioning.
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
                  ? "No active (non-excluded) images in the current selection."
                  : `All ${scopeItems.length} ${onlySelected ? "selected" : "active"} image(s) already have captions.`
              }
              actionLabel={
                scopeItems.length > 0 && !settings.overwriteExisting
                  ? "Overwrite existing"
                  : undefined
              }
              onAction={
                scopeItems.length > 0 && !settings.overwriteExisting
                  ? () => {
                      settings.setOverwriteExisting(true);
                      clearEmptyStatus();
                    }
                  : undefined
              }
            />
          )}

          {jobStatus && jobStatus.status !== "idle" && !(isEmptyJobStatus && noMatchingTargets) && (
            <WorkerJobProgressCard
              jobStatus={jobStatus}
              taskKind="autotag"
              runningIndicatorClass={imageTheme.progressIndicatorClass}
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
          startDisabled={isInstalling || needsRuntime || noMatchingTargets}
          startIcon={<Sparkles className="size-3.5" />}
          startLabel={
            targetCount > 0 ? `Start Auto-Tagging (${targetCount})` : "Start Auto-Tagging"
          }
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
