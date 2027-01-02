import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { HardwareFilterNotice } from "@/components/system/HardwareFilterNotice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import { TrainingEngineCard } from "@/features/training/studio/TrainingEngineCard";
import { TrainingMonitor } from "@/features/training/monitor/TrainingMonitor";
import type { RemoteServerStatusState } from "@/hooks/useRemoteServerStatus";
import type { TrainingConfig } from "@/lib/api";
import { isHeadlessWebRuntime } from "@/lib/runtime/backend-lifecycle";
import { type StudioRoute } from "@/lib/app/router";
import { recommendStepsForDataset } from "./trainingConfigHelpers";
import { ExecutionTargetCard } from "./ExecutionTargetCard";
import { TrainingAdvancedSection } from "./TrainingAdvancedSection";
import { TrainingHyperparamsCard } from "./TrainingHyperparamsCard";
import { TrainingIdentityCard } from "./TrainingIdentityCard";
import { TrainingLaunchSidebar } from "./TrainingLaunchSidebar";
import { TrainingProfileCard } from "./TrainingProfileCard";
import { TrainingSamplesCard } from "./TrainingSamplesCard";
import { TrainingStudioDialogs } from "./TrainingStudioDialogs";
import {
  hasPresetTrackedFieldChanged,
  resolveModelMemoryProfile,
  resolveTrainingHardwareContext,
} from "./trainingTaskPresets";
import { TrainingWorkspaceToolbar } from "./TrainingWorkspaceToolbar";
import { useTrainingCapabilities } from "./useTrainingCapabilities";
import { useTrainingEditablePresets } from "./useTrainingEditablePresets";
import { useTrainingStudioState } from "./useTrainingStudioState";
import { VideoTrainingParamsCard } from "./VideoTrainingParamsCard";

interface TrainingStudioProps {
  projectId: string;
  routeJobId: string | null;
  isActiveTab: boolean;
  remoteStatus?: RemoteServerStatusState;
  onNavigateRoute: (route: StudioRoute, options?: { replace?: boolean }) => void;
  onOpenSettings?: (scope: SettingsScope) => void;
  settingsVersion?: number;
}

export function TrainingStudio({
  projectId,
  routeJobId,
  isActiveTab,
  remoteStatus,
  onNavigateRoute,
  onOpenSettings,
  settingsVersion = 0,
}: TrainingStudioProps) {
  const [advancedOverride, setAdvancedOverride] = useState<boolean | null>(null);
  const [isPresetDirty, setIsPresetDirty] = useState(false);
  const appliedSmartDefaultRef = useRef(false);

  const studio = useTrainingStudioState({
    projectId,
    routeJobId,
    isActiveTab,
    settingsVersion,
    onNavigateRoute,
    appliedSmartDefaultRef,
  });

  const selectedDataset = studio.datasets.find((d) => d.id === projectId);
  const activeModality: "image" | "video" =
    selectedDataset?.modality === "video" ? "video" : "image";

  const caps = useTrainingCapabilities({
    isActiveTab,
    modality: activeModality,
    presetsData: studio.presetsData,
    remoteProbe: remoteStatus?.probe ?? null,
    datasetItemCount: selectedDataset?.item_count,
    config: studio.config,
    setConfig: studio.setConfig,
    activeTaskPresetId: studio.activeTaskPresetId,
    setActiveTaskPresetId: studio.setActiveTaskPresetId,
    setActiveCommunityPresetId: studio.setActiveCommunityPresetId,
    appliedSmartDefaultRef,
  });

  const configRef = useRef(studio.config);
  useEffect(() => {
    configRef.current = studio.config;
  });

  const { setConfig: setStudioConfig, setActiveTaskPresetId, setActiveCommunityPresetId } = studio;
  const setManualConfig: Dispatch<SetStateAction<TrainingConfig>> = useCallback(
    (updater) => {
      const prev = configRef.current;
      const next = typeof updater === "function" ? updater(prev) : updater;
      const trackedChanged = hasPresetTrackedFieldChanged(prev, next);
      const finalNext = trackedChanged ? { ...next, preset_id: null } : next;
      configRef.current = finalNext;
      setStudioConfig(finalNext);
      if (trackedChanged) {
        setActiveTaskPresetId(null);
        setIsPresetDirty(true);
      }
    },
    [setActiveTaskPresetId, setStudioConfig],
  );

  const selectedJob = studio.jobs.find((j) => j.id === studio.selectedJobId) ?? null;
  const selectedBaseModel = (studio.presetsData?.models ?? []).find(
    (m) => m.id === caps.effectiveBaseModel,
  );
  const recommendedSteps =
    activeModality === "video"
      ? (selectedBaseModel?.default_steps ?? 1500)
      : recommendStepsForDataset(
          selectedDataset?.item_count,
          selectedBaseModel?.default_steps ?? 1000,
        );
  const isMonitorMode = studio.mode === "monitor" && Boolean(selectedJob);
  const advancedOpen = advancedOverride ?? !caps.hideUnsupported;
  const canStart =
    studio.preflight !== null
      ? studio.preflight.can_start
      : Boolean(selectedDataset && selectedDataset.tagged_count > 0);
  const isRemoteTarget = studio.config.engine === "remote";
  const isAppleGpu = caps.capabilities?.hardware.gpu_vendor === "apple";
  const showEnginePath =
    (!caps.effectiveHideUnsupported || Boolean(studio.config.ai_toolkit_path?.trim())) &&
    !isRemoteTarget &&
    !isAppleGpu;
  const hw = caps.capabilities?.hardware;
  const autoManagedMemoryCount =
    caps.effectiveHideUnsupported &&
    hw &&
    (hw.gpu_vendor === "cpu" ||
      (hw.gpu_vendor !== "apple" && hw.vram_total_mb > 0 && hw.vram_total_mb < 14.5 * 1024) ||
      (hw.gpu_vendor === "apple" && hw.ram_total_mb > 0 && hw.ram_total_mb < 32 * 1024))
      ? 3
      : 0;
  const samplesHiddenCount =
    caps.filteredPreviewModes.hiddenCount +
    (caps.effectiveHideUnsupported && !showEnginePath && !isRemoteTarget && !isAppleGpu ? 1 : 0);
  const samplesUnsupportedCount = caps.filteredPreviewModes.unsupportedCount;
  const remoteGpu = remoteStatus?.probe?.gpus?.[0];
  const availableVramMb = isRemoteTarget
    ? (remoteGpu?.vram_total_mb ?? 0)
    : (studio.presetsData?.detected_vram_mb ?? 0);
  const targetLabel = isRemoteTarget
    ? (remoteGpu?.name ?? "Remote GPU")
    : (studio.presetsData?.detected_gpu ?? "CPU mode");

  const editablePresets = useTrainingEditablePresets({
    isActiveTab,
    modality: activeModality,
    effectiveBaseModel: caps.effectiveBaseModel,
    availableVramMb,
    config: studio.config,
    communityPresets: studio.presetsData?.community_presets ?? [],
    activeCommunityPresetId: studio.activeCommunityPresetId,
    setActiveCommunityPresetId,
    isPresetDirty,
    setIsPresetDirty,
  });

  const mergedVisibleCommunityPresets = caps.filteredCommunityPresets.visible.map((item) => {
    const merged = editablePresets.mergedCommunityPresets.find((p) => p.id === item.preset.id);
    return merged ? { ...item, preset: merged } : item;
  });

  const workspaceMain = (
    <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <TrainingWorkspaceToolbar
        modality={activeModality}
        isMonitorMode={isMonitorMode}
        jobs={studio.jobs}
        selectedJob={selectedJob}
        presetsData={studio.presetsData}
        config={studio.config}
        remoteProbe={remoteStatus?.probe ?? null}
        starting={studio.starting}
        previewingYaml={studio.previewingYaml}
        canStart={canStart}
        onNewRun={studio.openConfigureMode}
        onSelectJob={studio.openMonitorJob}
        onPreviewYaml={() => void studio.handlePreviewYaml(caps.effectiveConfig)}
      />

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto max-w-6xl p-4 sm:p-6">
          {isMonitorMode && selectedJob ? (
            <TrainingMonitor
              key={selectedJob.id}
              job={selectedJob}
              onJobUpdated={studio.handleJobUpdated}
              onEditConfig={studio.handleEditJobConfig}
              onApplyQuickFix={studio.handleApplyQuickFix}
              onOpenSettings={onOpenSettings}
              onRequestDelete={studio.setDeleteJobTarget}
            />
          ) : (
            <form
              id="training-config-form"
              onSubmit={(e) => void studio.handleStartTraining(e, caps.effectiveConfig)}
              className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start xl:grid-cols-[minmax(0,1fr)_360px]"
            >
              <div className="min-w-0 space-y-5">
                {studio.error && (
                  <Alert variant="destructive">
                    <AlertDescription className="text-xs">{studio.error}</AlertDescription>
                  </Alert>
                )}

                {!isHeadlessWebRuntime() && (
                  <ExecutionTargetCard
                    config={studio.config}
                    remoteConfig={remoteStatus?.config ?? studio.remoteConfig}
                    remoteProbe={remoteStatus?.probe ?? null}
                    hasLocalGpu={(caps.capabilities?.hardware.gpu_vendor ?? "cpu") !== "cpu"}
                    onSelectTarget={(target) => {
                      const nextIsRemote = target === "remote";
                      const nextHw = resolveTrainingHardwareContext({
                        hardware: caps.capabilities?.hardware,
                        remoteProbe: remoteStatus?.probe ?? null,
                        isRemote: nextIsRemote,
                        supportsBnb: caps.supportsBnb,
                      });
                      const nextMemory = resolveModelMemoryProfile(
                        selectedBaseModel,
                        studio.config.custom_model_arch,
                        activeModality,
                        nextHw,
                        false,
                      );
                      studio.setConfig((prev) => ({
                        ...prev,
                        engine: nextIsRemote ? "remote" : undefined,
                        dry_run: nextIsRemote ? false : !studio.presetsData?.engine_health?.ready,
                        ...(studio.activeTaskPresetId || studio.activeCommunityPresetId
                          ? {}
                          : nextMemory),
                      }));
                      if (studio.activeCommunityPresetId) {
                        const activePreset = editablePresets.mergedCommunityPresets.find(
                          (p) => p.id === studio.activeCommunityPresetId,
                        );
                        if (activePreset) {
                          setIsPresetDirty(false);
                          studio.applyCommunityPreset(activePreset, {
                            modality: activeModality,
                            datasetItemCount: selectedDataset?.item_count,
                            recommendedMemory: nextMemory,
                            autoTuneMemory: !nextIsRemote && caps.hideUnsupported,
                          });
                        }
                      } else if (studio.activeTaskPresetId) {
                        caps.handleSelectTaskPreset(studio.activeTaskPresetId, nextHw);
                      }
                    }}
                    onOpenSettings={onOpenSettings}
                  />
                )}

                {studio.config.engine !== "remote" && (
                  <TrainingEngineCard
                    initialHealth={studio.presetsData?.engine_health ?? null}
                    customPath={studio.config.ai_toolkit_path ?? undefined}
                    onHealthChanged={studio.handleEngineHealthChanged}
                  />
                )}

                <TrainingIdentityCard
                  modality={activeModality}
                  config={studio.config}
                  setConfig={studio.setConfig}
                  selectedDataset={selectedDataset}
                  models={studio.presetsData?.models ?? []}
                  visibleModels={caps.filteredModels.visible}
                  indexedModels={studio.indexedModels}
                  preflight={studio.preflight}
                  onModelStorageUpdated={studio.handleModelStorageUpdated}
                  effectiveBaseModel={caps.effectiveBaseModel}
                  selectedBaseModel={selectedBaseModel}
                  baseModelCapMap={caps.baseModelCapMap}
                  selectedModelCap={caps.selectedModelCap}
                  onSelectBaseModel={caps.handleSelectBaseModel}
                  onRunNameChange={studio.handleRunNameChange}
                  onEditProject={() => studio.setEditProjectOpen(true)}
                  onOpenSettings={onOpenSettings}
                />

                <TrainingProfileCard
                  modality={activeModality}
                  datasetItemCount={selectedDataset?.item_count}
                  effectiveHideUnsupported={caps.effectiveHideUnsupported}
                  activeTaskPresetId={studio.activeTaskPresetId}
                  communityPresets={mergedVisibleCommunityPresets}
                  overriddenCommunityIds={editablePresets.overriddenCommunityIds}
                  hiddenCommunityPresetsCount={caps.filteredCommunityPresets.hiddenCount}
                  hiddenCommunityVramSummary={caps.filteredCommunityPresets.hiddenVramSummary}
                  activeCommunityPresetId={studio.activeCommunityPresetId}
                  customPresets={editablePresets.customPresets}
                  availableVramGb={availableVramMb / 1024}
                  hasUnsavedPresetChanges={editablePresets.hasUnsavedPresetChanges}
                  savingPreset={editablePresets.saving}
                  isActiveCustomPreset={Boolean(editablePresets.activeCustomPreset)}
                  isActiveOverridden={editablePresets.isActiveOverridden}
                  activePresetName={
                    editablePresets.activeCustomPreset?.name ??
                    editablePresets.activeCommunityPreset?.name
                  }
                  activePresetDescription={
                    editablePresets.activeCustomPreset?.description ??
                    editablePresets.activeCommunityPreset?.description
                  }
                  onApplyCommunityPreset={(preset) => {
                    setIsPresetDirty(false);
                    studio.applyCommunityPreset(preset, {
                      modality: activeModality,
                      datasetItemCount: selectedDataset?.item_count,
                      recommendedMemory: caps.recommendedMemory,
                      autoTuneMemory: caps.effectiveHideUnsupported,
                    });
                  }}
                  onApplyCustomPreset={(preset) => {
                    setIsPresetDirty(false);
                    setActiveTaskPresetId(null);
                    setActiveCommunityPresetId(preset.id);
                    const o = preset.overrides;
                    setStudioConfig((prev) => ({
                      ...prev,
                      preset_id: null,
                      ...(o.lora_rank != null ? { lora_rank: o.lora_rank } : {}),
                      ...(o.lora_alpha != null ? { lora_alpha: o.lora_alpha } : {}),
                      ...(o.steps != null ? { steps: o.steps } : {}),
                      ...(o.learning_rate != null ? { learning_rate: o.learning_rate } : {}),
                      ...(o.batch_size != null ? { batch_size: o.batch_size } : {}),
                      ...(o.gradient_accumulation != null
                        ? { gradient_accumulation: o.gradient_accumulation }
                        : {}),
                      ...(o.resolution && o.resolution.length > 0
                        ? { resolution: [...o.resolution] }
                        : {}),
                      ...(o.optimizer != null ? { optimizer: o.optimizer } : {}),
                      ...(o.dtype != null ? { dtype: o.dtype } : {}),
                      ...(o.quantize != null ? { quantize: o.quantize } : {}),
                      ...(o.quantization_precision != null
                        ? { quantization_precision: o.quantization_precision }
                        : {}),
                      ...(o.low_vram != null ? { low_vram: o.low_vram } : {}),
                      ...(o.gradient_checkpointing != null
                        ? { gradient_checkpointing: o.gradient_checkpointing }
                        : {}),
                      ...(o.cache_text_embeddings != null
                        ? { cache_text_embeddings: o.cache_text_embeddings }
                        : {}),
                      ...(o.preview_mode != null ? { preview_mode: o.preview_mode } : {}),
                      ...(o.checkpoint_count != null
                        ? { checkpoint_count: o.checkpoint_count }
                        : {}),
                      ...(activeModality === "video" && o.video_num_frames != null
                        ? { video_num_frames: o.video_num_frames }
                        : {}),
                      ...(activeModality === "video" && o.video_fps != null
                        ? { video_fps: o.video_fps, sample_fps: o.video_fps }
                        : {}),
                    }));
                  }}
                  onSaveActivePreset={editablePresets.handleSaveActive}
                  onSaveAsNewPreset={editablePresets.handleSaveAsNew}
                  onRenameActivePreset={editablePresets.handleRenameActive}
                  onResetActivePreset={async () => {
                    if (!studio.activeCommunityPresetId) return;
                    const defaultPreset = await editablePresets.handleResetCommunityPreset(
                      studio.activeCommunityPresetId,
                    );
                    if (defaultPreset) {
                      studio.applyCommunityPreset(defaultPreset, {
                        modality: activeModality,
                        datasetItemCount: selectedDataset?.item_count,
                        recommendedMemory: caps.recommendedMemory,
                        autoTuneMemory: caps.effectiveHideUnsupported,
                      });
                    }
                  }}
                  onDeleteCustomPreset={editablePresets.handleDeleteCustomPreset}
                  onOpenSettings={onOpenSettings}
                  autoManageMemory={caps.autoManageMemory}
                  memoryAutoTuned={caps.memoryAutoTuned}
                  onAutoTuneMemory={caps.handleAutoTuneMemory}
                  targetLabel={targetLabel}
                  selectedBaseModelName={selectedBaseModel?.name}
                  selectedBaseModelQtype={selectedBaseModel?.toolkit?.qtype}
                  effectiveBaseModel={caps.effectiveBaseModel}
                  effectiveDtype={caps.effectiveDtype}
                  effectiveOptimizer={caps.effectiveOptimizer}
                  effectivePreviewMode={caps.effectivePreviewMode}
                  config={studio.config}
                  headerNotice={
                    studio.config.engine !== "remote" ? (
                      <HardwareFilterNotice
                        variant="inline"
                        hardware={caps.capabilities?.hardware}
                        hideUnsupported={caps.hideUnsupported}
                        hiddenCount={caps.totalHiddenCount}
                        unsupportedCount={caps.totalUnsupportedCount}
                        onOpenSettings={onOpenSettings}
                      />
                    ) : undefined
                  }
                />

                {activeModality === "video" && (
                  <VideoTrainingParamsCard
                    config={studio.config}
                    setConfig={setManualConfig}
                    selectedBaseModel={selectedBaseModel}
                  />
                )}

                <TrainingAdvancedSection
                  open={advancedOpen}
                  onOpenChange={setAdvancedOverride}
                  config={studio.config}
                  effectiveOptimizer={caps.effectiveOptimizer}
                  effectiveDtype={caps.effectiveDtype}
                  effectivePreviewMode={caps.effectivePreviewMode}
                >
                  <TrainingHyperparamsCard
                    config={studio.config}
                    setConfig={setManualConfig}
                    modality={activeModality}
                    datasetItemCount={selectedDataset?.item_count}
                    recommendedSteps={recommendedSteps}
                    selectedBaseModelName={selectedBaseModel?.name}
                    selectedBaseModelQtype={selectedBaseModel?.toolkit?.qtype}
                    isRemoteTarget={isRemoteTarget}
                    hideUnsupported={caps.effectiveHideUnsupported}
                    hardware={caps.capabilities?.hardware}
                    loraRankMax={caps.loraRankMax}
                    loraAlphaMax={caps.loraAlphaMax}
                    effectiveOptimizer={caps.effectiveOptimizer}
                    effectiveDtype={caps.effectiveDtype}
                    visibleOptimizers={caps.filteredOptimizers.visible}
                    visibleDtypes={caps.filteredDtypes.visible}
                    optimizerCapMap={caps.optimizerCapMap}
                    dtypeCapMap={caps.dtypeCapMap}
                    selectedOptimizerCap={caps.selectedOptimizerCap}
                    selectedDtypeCap={caps.selectedDtypeCap}
                    headerNotice={
                      studio.config.engine !== "remote" ? (
                        <HardwareFilterNotice
                          variant="inline"
                          hardware={caps.capabilities?.hardware}
                          hideUnsupported={caps.effectiveHideUnsupported}
                          hiddenCount={
                            caps.filteredOptimizers.hiddenCount +
                            caps.filteredDtypes.hiddenCount +
                            autoManagedMemoryCount
                          }
                          unsupportedCount={
                            caps.filteredOptimizers.unsupportedCount +
                            caps.filteredDtypes.unsupportedCount
                          }
                          onOpenSettings={onOpenSettings}
                        />
                      ) : undefined
                    }
                  />

                  <TrainingSamplesCard
                    config={studio.config}
                    setConfig={setManualConfig}
                    datasetItemCount={selectedDataset?.item_count}
                    effectivePromptsText={studio.effectivePromptsText}
                    customPromptsText={studio.customPromptsText}
                    onPromptsChange={studio.setCustomPromptsText}
                    defaultToolkitPath={studio.presetsData?.ai_toolkit_path}
                    hideUnsupported={caps.effectiveHideUnsupported}
                    effectivePreviewMode={caps.effectivePreviewMode}
                    visiblePreviewModes={caps.filteredPreviewModes.visible}
                    previewModeCapMap={caps.previewModeCapMap}
                    selectedPreviewModeCap={caps.selectedPreviewModeCap}
                    showEnginePath={showEnginePath}
                    headerNotice={
                      studio.config.engine !== "remote" ? (
                        <HardwareFilterNotice
                          variant="inline"
                          hardware={caps.capabilities?.hardware}
                          hideUnsupported={caps.effectiveHideUnsupported}
                          hiddenCount={samplesHiddenCount}
                          unsupportedCount={samplesUnsupportedCount}
                          onOpenSettings={onOpenSettings}
                        />
                      ) : undefined
                    }
                  />
                </TrainingAdvancedSection>
              </div>

              <TrainingLaunchSidebar
                config={studio.config}
                effectiveConfig={caps.effectiveConfig}
                selectedDataset={selectedDataset}
                selectedBaseModel={selectedBaseModel}
                preflight={studio.preflight}
                refreshSignal={studio.engineRefreshNonce + settingsVersion}
                availableVramMb={availableVramMb}
                targetLabel={targetLabel}
                starting={studio.starting}
                previewingYaml={studio.previewingYaml}
                canStart={canStart}
                onPreflightChange={studio.setPreflight}
                onOpenSettings={onOpenSettings}
                onPreflightAction={studio.handlePreflightAction}
                onPreviewYaml={() => void studio.handlePreviewYaml(caps.effectiveConfig)}
              />
            </form>
          )}
        </div>
      </ScrollArea>
    </section>
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {workspaceMain}

      <TrainingStudioDialogs
        yamlOpen={studio.yamlOpen}
        onYamlOpenChange={studio.setYamlOpen}
        yamlPreview={studio.yamlPreview}
        deleteJobTarget={studio.deleteJobTarget}
        onCloseDeleteDialog={() => studio.setDeleteJobTarget(null)}
        onConfirmDeleteJob={() => void studio.handleConfirmDeleteJob()}
        editDatasetTarget={studio.editProjectOpen ? (selectedDataset ?? null) : null}
        onCloseEditDataset={() => studio.setEditProjectOpen(false)}
        onUpdateDataset={studio.handleUpdateProjectDataset}
      />
    </div>
  );
}
