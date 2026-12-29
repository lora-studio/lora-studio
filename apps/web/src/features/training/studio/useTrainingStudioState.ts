import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  api,
  type CommunityPreset,
  type DatasetSummary,
  type DatasetUpdate,
  type IndexedModelInfo,
  type RemoteServerConfigResponse,
  type TrainingConfig,
  type TrainingEngineHealth,
  type TrainingJob,
  type TrainingPreflightResponse,
  type TrainingPresetsResponse,
} from "@/lib/api";
import { notifyProjectSummaryChanged } from "@/lib/app/jobs-events";
import { projectRoute, type StudioRoute } from "@/lib/app/router";
import { UI_STORAGE_KEYS, writeStoredString } from "@/lib/app/ui-state";
import { buildCommunityPresetConfigPatch } from "./communityPresets";
import {
  applyBaseModelSelection,
  buildDefaultPromptsText,
  createInitialTrainingConfig,
  findActiveProjectJob,
  resolveCustomModelArch,
} from "./trainingConfigHelpers";
import type { ModelMemoryProfile } from "./trainingMemoryProfile";
import type { TrainingTaskPresetId } from "./trainingTaskPresets";
import { useCatalogAutoSync } from "./useCatalogAutoSync";
import { useTrainingJobActions } from "./useTrainingJobActions";

interface UseTrainingStudioStateParams {
  projectId: string;
  routeJobId: string | null;
  isActiveTab: boolean;
  settingsVersion?: number;
  onNavigateRoute: (route: StudioRoute, options?: { replace?: boolean }) => void;
  appliedSmartDefaultRef: RefObject<boolean>;
}

const TRAINABLE_COMPONENTS = new Set(["checkpoint", "transformer", "unet"]);

function filterTrainableIndexedModels(models: IndexedModelInfo[]): IndexedModelInfo[] {
  return models.filter(
    (m) => m.format === "diffusers" || TRAINABLE_COMPONENTS.has(m.component ?? ""),
  );
}

function resolveDefaultRunName(name: string, targetModality: "image" | "video"): string {
  if (targetModality === "video" && name === "my-photo-lora-v1") return "my-video-lora-v1";
  if (targetModality === "image" && name === "my-video-lora-v1") return "my-photo-lora-v1";
  return name;
}

export function useTrainingStudioState({
  projectId,
  routeJobId,
  isActiveTab,
  settingsVersion = 0,
  onNavigateRoute,
  appliedSmartDefaultRef,
}: UseTrainingStudioStateParams) {
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [presetsData, setPresetsData] = useState<TrainingPresetsResponse | null>(null);
  const [indexedModels, setIndexedModels] = useState<IndexedModelInfo[]>([]);
  const [remoteConfig, setRemoteConfig] = useState<RemoteServerConfigResponse | null>(null);
  const [jobs, setJobs] = useState<TrainingJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(() => routeJobId);
  const [mode, setMode] = useState<"configure" | "monitor">(() =>
    routeJobId ? "monitor" : "configure",
  );

  const [config, setConfig] = useState<TrainingConfig>(() =>
    createInitialTrainingConfig(projectId),
  );
  const [customPromptsText, setCustomPromptsText] = useState<string | null>(null);
  const [activeTaskPresetId, setActiveTaskPresetId] = useState<TrainingTaskPresetId | null>(null);
  const [activeCommunityPresetId, setActiveCommunityPresetId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<TrainingPreflightResponse | null>(null);
  const [engineRefreshNonce, setEngineRefreshNonce] = useState(0);
  const [editProjectOpen, setEditProjectOpen] = useState(false);

  const selectedJobIdRef = useRef(selectedJobId);
  const wasActiveTabRef = useRef(isActiveTab);
  const explicitConfigureRef = useRef(false);
  const isActiveTabRef = useRef(isActiveTab);
  const routeJobIdRef = useRef(routeJobId);
  const activeProjectIdRef = useRef(projectId);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const lastNavStateRef = useRef({ isActiveTab, routeJobId, projectId });
  const prevProjectModalityRef = useRef<"image" | "video" | null>(null);

  useEffect(() => {
    selectedJobIdRef.current = selectedJobId;
    isActiveTabRef.current = isActiveTab;
    routeJobIdRef.current = routeJobId;
    activeProjectIdRef.current = projectId;
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  // Synchronize external routeJobId/isActiveTab changes without resetting when hidden
  const [prevRouteSync, setPrevRouteSync] = useState({ isActiveTab, routeJobId });
  if (isActiveTab !== prevRouteSync.isActiveTab || routeJobId !== prevRouteSync.routeJobId) {
    const wasActive = prevRouteSync.isActiveTab;
    const prevJobId = prevRouteSync.routeJobId;
    setPrevRouteSync({ isActiveTab, routeJobId });
    if (isActiveTab) {
      if (routeJobId) {
        setSelectedJobId(routeJobId);
        setMode("monitor");
      } else if (wasActive && prevJobId !== null) {
        setSelectedJobId(null);
        setMode("configure");
      } else if (!wasActive) {
        const activeJob = findActiveProjectJob(jobs, projectId);
        if (activeJob) {
          setSelectedJobId(activeJob.id);
          setMode("monitor");
        } else {
          setSelectedJobId(null);
          setMode("configure");
        }
      }
    }
  }

  // Synchronize incoming projectId changes
  const [prevProjectId, setPrevProjectId] = useState<string>(projectId);
  if (projectId !== prevProjectId) {
    setPrevProjectId(projectId);
    const prevDs = datasets.find((d) => d.id === prevProjectId);
    const ds = datasets.find((d) => d.id === projectId);
    const prevModality = prevDs?.modality ?? null;
    const targetModality = ds?.modality ?? "image";
    const modalityChanged = prevModality !== null && prevModality !== targetModality;
    const curModel = presetsData?.models.find((m) => m.id === config.base_model);
    const needsModelSwitch =
      modalityChanged ||
      (Boolean(curModel) &&
        curModel?.modality !== "both" &&
        (curModel?.modality ?? "image") !== targetModality);
    const fallbackModel = needsModelSwitch
      ? targetModality === "video"
        ? (presetsData?.models.find((m) => m.id === "wan21-1.3b") ??
          presetsData?.models.find((m) => m.modality === "video"))
        : (presetsData?.models.find((m) => m.id === "sdxl") ??
          presetsData?.models.find((m) => (m.modality ?? "image") === "image"))
      : undefined;
    if (needsModelSwitch) {
      setActiveTaskPresetId(null);
      setActiveCommunityPresetId(null);
    }
    setCustomPromptsText(null);
    setConfig((prev) => {
      const next = fallbackModel
        ? applyBaseModelSelection(prev, fallbackModel, fallbackModel.id, targetModality)
        : prev.base_model === "custom"
          ? {
              ...prev,
              custom_model_arch: resolveCustomModelArch(prev.custom_model_arch, targetModality),
            }
          : prev;
      return {
        ...next,
        name: resolveDefaultRunName(prev.name, targetModality),
        dataset_id: projectId,
        trigger_word: ds?.trigger_word ?? "",
        ...(needsModelSwitch ? { preset_id: null } : {}),
      };
    });
    if (!routeJobId) {
      const activeJob = findActiveProjectJob(jobs, projectId);
      if (activeJob) {
        setSelectedJobId(activeJob.id);
        setMode("monitor");
      } else {
        setMode("configure");
        setSelectedJobId(null);
      }
    }
  }

  const handleEngineHealthChanged = useCallback(
    (health: TrainingEngineHealth, options?: { fromInstall?: boolean }) => {
      setPresetsData((prev) =>
        prev
          ? {
              ...prev,
              ai_toolkit_installed: Boolean(health.installed),
              ai_toolkit_path: health.engine_path ?? null,
              engine_health: health,
            }
          : prev,
      );
      if (options?.fromInstall && health.ready) {
        setConfig((prev) => (prev.dry_run ? { ...prev, dry_run: false } : prev));
      }
      setEngineRefreshNonce((n) => n + 1);
    },
    [],
  );

  const handleModelStorageUpdated = useCallback((models: IndexedModelInfo[]) => {
    setIndexedModels(filterTrainableIndexedModels(models));
    setEngineRefreshNonce((n) => n + 1);
  }, []);

  const handleJobUpdated = useCallback((fresh: TrainingJob) => {
    setJobs((prev) => prev.map((j) => (j.id === fresh.id ? fresh : j)));
  }, []);

  const applyCommunityPreset = useCallback(
    (
      preset: CommunityPreset,
      options: {
        modality: "image" | "video";
        datasetItemCount?: number;
        recommendedMemory?: ModelMemoryProfile;
        autoTuneMemory?: boolean;
      },
    ) => {
      setActiveCommunityPresetId(preset.id);
      setActiveTaskPresetId(null);
      const patch = buildCommunityPresetConfigPatch(preset, options);
      setConfig((prev) => ({ ...prev, ...patch, preset_id: preset.id }));
    },
    [],
  );

  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const reqProjectId = projectId;
    try {
      const [dsList, presetRes, jobList, storageRes, remoteRes] = await Promise.all([
        api.listDatasets(),
        api.getTrainingPresets(),
        api.listTrainingJobs(),
        api.getModelStorage().catch(() => null),
        api.getRemoteServerConfig().catch(() => null),
      ]);
      if (
        !mountedRef.current ||
        seq !== loadSeqRef.current ||
        activeProjectIdRef.current !== reqProjectId
      ) {
        return;
      }
      setDatasets(dsList);
      setPresetsData(presetRes);
      setJobs(jobList);
      setRemoteConfig(remoteRes);
      if (storageRes) {
        setIndexedModels(filterTrainableIndexedModels(storageRes.models ?? []));
      }

      const projectJobList = jobList.filter((j) => j.dataset_id === reqProjectId);
      if (
        selectedJobIdRef.current &&
        !projectJobList.some((j) => j.id === selectedJobIdRef.current)
      ) {
        setSelectedJobId(null);
        setMode("configure");
      } else if (
        isActiveTabRef.current &&
        !routeJobIdRef.current &&
        !explicitConfigureRef.current
      ) {
        const activeJob = findActiveProjectJob(jobList, reqProjectId);
        if (activeJob) {
          setSelectedJobId(activeJob.id);
          setMode("monitor");
          onNavigateRoute(projectRoute(reqProjectId, "train", { jobId: activeJob.id }), {
            replace: true,
          });
        }
      }

      if (!appliedSmartDefaultRef.current) {
        setConfig((prev) => ({
          ...prev,
          dry_run: !presetRes.engine_health?.ready,
        }));
      }

      setConfig((prev) => {
        const chosenDs = dsList.find((d) => d.id === reqProjectId);
        const targetModality = chosenDs?.modality ?? "image";
        const modalityChanged =
          prevProjectModalityRef.current !== null &&
          prevProjectModalityRef.current !== targetModality;
        const curModel = presetRes.models.find((m) => m.id === prev.base_model);
        const needsModelSwitch =
          modalityChanged ||
          (Boolean(curModel) &&
            curModel?.modality !== "both" &&
            (curModel?.modality ?? "image") !== targetModality);
        const nextBase = needsModelSwitch
          ? targetModality === "video"
            ? (presetRes.models.find((m) => m.id === "wan21-1.3b") ??
              presetRes.models.find((m) => m.modality === "video"))
            : (presetRes.models.find((m) => m.id === "sdxl") ??
              presetRes.models.find((m) => (m.modality ?? "image") === "image"))
          : undefined;
        const updated = nextBase
          ? applyBaseModelSelection(prev, nextBase, nextBase.id, targetModality)
          : prev.base_model === "custom"
            ? {
                ...prev,
                custom_model_arch: resolveCustomModelArch(prev.custom_model_arch, targetModality),
              }
            : prev;
        return {
          ...updated,
          name: resolveDefaultRunName(prev.name, targetModality),
          dataset_id: reqProjectId,
          trigger_word: chosenDs ? chosenDs.trigger_word : (prev.trigger_word ?? ""),
        };
      });
    } catch {
      // handled globally
    }
  }, [appliedSmartDefaultRef, onNavigateRoute, projectId]);

  useEffect(() => {
    const ds = datasets.find((d) => d.id === projectId);
    if (!ds) return;
    const nextModality: "image" | "video" = ds.modality === "video" ? "video" : "image";
    if (
      prevProjectModalityRef.current !== null &&
      prevProjectModalityRef.current !== nextModality
    ) {
      appliedSmartDefaultRef.current = false;
    }
    prevProjectModalityRef.current = nextModality;
  }, [appliedSmartDefaultRef, datasets, projectId]);

  useEffect(() => {
    const prev = lastNavStateRef.current;
    if (projectId !== prev.projectId || (isActiveTab && !prev.isActiveTab)) {
      explicitConfigureRef.current = false;
    } else if (isActiveTab && prev.isActiveTab && prev.routeJobId !== null && routeJobId === null) {
      explicitConfigureRef.current = true;
    }
    lastNavStateRef.current = { isActiveTab, routeJobId, projectId };

    if (
      isActiveTab &&
      !routeJobId &&
      mode === "monitor" &&
      selectedJobId &&
      !explicitConfigureRef.current
    ) {
      onNavigateRoute(projectRoute(projectId, "train", { jobId: selectedJobId }), {
        replace: true,
      });
    }
  }, [isActiveTab, mode, onNavigateRoute, projectId, routeJobId, selectedJobId]);

  useEffect(() => {
    writeStoredString(UI_STORAGE_KEYS.trainingMode, mode);
  }, [mode]);

  useEffect(() => {
    writeStoredString(UI_STORAGE_KEYS.trainingJobId, selectedJobId);
  }, [selectedJobId]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => {
      window.clearTimeout(id);
      loadSeqRef.current += 1;
    };
  }, [loadAll, settingsVersion]);

  useCatalogAutoSync(
    isActiveTab,
    useCallback(() => {
      void loadAll();
    }, [loadAll]),
  );

  // Refresh dataset list, training jobs, synced trigger word, and preflight when switching back to Training
  useEffect(() => {
    const wasActive = wasActiveTabRef.current;
    wasActiveTabRef.current = isActiveTab;
    if (!isActiveTab || wasActive) return;

    let cancelled = false;
    void Promise.all([api.listDatasets(), api.listTrainingJobs()])
      .then(([dsList, jobList]) => {
        if (cancelled) return;
        setDatasets(dsList);
        setJobs(jobList);
        if (!routeJobIdRef.current && !explicitConfigureRef.current) {
          const activeJob = findActiveProjectJob(jobList, projectId);
          if (activeJob) {
            setSelectedJobId(activeJob.id);
            setMode("monitor");
            onNavigateRoute(projectRoute(projectId, "train", { jobId: activeJob.id }), {
              replace: true,
            });
          }
        }
        setConfig((prev) => {
          const freshDs = dsList.find((d) => d.id === projectId);
          if (!freshDs) return prev;
          return {
            ...prev,
            dataset_id: projectId,
            trigger_word: freshDs.trigger_word,
          };
        });
        setEngineRefreshNonce((n) => n + 1);
      })
      .catch(() => {
        if (!cancelled) {
          setEngineRefreshNonce((n) => n + 1);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isActiveTab, onNavigateRoute, projectId]);

  const openConfigureMode = useCallback(() => {
    explicitConfigureRef.current = true;
    setMode("configure");
    setSelectedJobId(null);
    onNavigateRoute(projectRoute(projectId, "train"));
  }, [onNavigateRoute, projectId]);

  const openMonitorJob = useCallback(
    (jobId: string) => {
      explicitConfigureRef.current = false;
      setSelectedJobId(jobId);
      setMode("monitor");
      onNavigateRoute(projectRoute(projectId, "train", { jobId }));
    },
    [onNavigateRoute, projectId],
  );

  const handleUpdateProjectDataset = useCallback(
    async (datasetId: string, payload: DatasetUpdate) => {
      try {
        const updated = await api.updateDataset(datasetId, payload);
        if (!mountedRef.current) return;
        setDatasets((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
        if (updated.id === activeProjectIdRef.current) {
          setConfig((prev) => ({
            ...prev,
            dataset_id: updated.id,
            trigger_word: updated.trigger_word,
          }));
          setEngineRefreshNonce((n) => n + 1);
        }
        notifyProjectSummaryChanged(updated.id);
        toast.success(`Updated project "${updated.name}"`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to update project");
        throw err;
      }
    },
    [],
  );

  const projectTriggerWord = datasets.find((d) => d.id === projectId)?.trigger_word ?? "";

  const projectJobs = useMemo(
    () => jobs.filter((j) => j.dataset_id === projectId),
    [jobs, projectId],
  );

  const selectedModelMeta = presetsData?.models.find((m) => m.id === config.base_model);
  const effectivePromptsText =
    customPromptsText ??
    buildDefaultPromptsText(
      config.trigger_word ?? "",
      selectedModelMeta?.toolkit?.default_sample_prompts,
    );

  const actions = useTrainingJobActions({
    projectId,
    projectTriggerWord,
    setConfig,
    effectivePromptsText,
    setCustomPromptsText,
    presetsData,
    selectedJobId,
    setJobs,
    setActiveTaskPresetId,
    setActiveCommunityPresetId,
    setError,
    appliedSmartDefaultRef,
    openConfigureMode,
    openMonitorJob,
    onNavigateRoute,
  });

  return {
    datasets,
    presetsData,
    indexedModels,
    remoteConfig,
    jobs: projectJobs,
    selectedJobId,
    mode,
    config,
    setConfig,
    customPromptsText,
    setCustomPromptsText,
    effectivePromptsText,
    activeTaskPresetId,
    setActiveTaskPresetId,
    activeCommunityPresetId,
    setActiveCommunityPresetId,
    error,
    preflight,
    setPreflight,
    engineRefreshNonce,
    editProjectOpen,
    setEditProjectOpen,
    handleUpdateProjectDataset,
    handleEngineHealthChanged,
    handleModelStorageUpdated,
    handleJobUpdated,
    applyCommunityPreset,
    openConfigureMode,
    openMonitorJob,
    ...actions,
  };
}
