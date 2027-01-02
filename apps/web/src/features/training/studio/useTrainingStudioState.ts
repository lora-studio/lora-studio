import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  api,
  type DatasetSummary,
  type DatasetUpdate,
  type IndexedModelInfo,
  type ModelStorageResponse,
  type RemoteServerConfigResponse,
  type TrainingConfig,
  type TrainingEngineHealth,
  type TrainingJob,
  type TrainingPreflightResponse,
  type TrainingPresetsResponse,
} from "@/lib/api";
import { notifyProjectSummaryChanged } from "@/lib/app/jobs-events";
import { CACHE_KEYS, fetchWithCache, getCachedValue, setCachedValue } from "@/lib/app/query-cache";
import { projectRoute, type StudioRoute } from "@/lib/app/router";
import { UI_STORAGE_KEYS, writeStoredString } from "@/lib/app/ui-state";
import { buildCommunityPresetConfigPatch, type EditableCommunityPreset } from "./communityPresets";
import {
  buildDefaultPromptsText,
  createInitialTrainingConfig,
  findActiveProjectJob,
} from "./trainingConfigHelpers";
import type { ModelMemoryProfile } from "./trainingMemoryProfile";
import {
  buildDefaultRunName,
  buildProjectSwitchConfigUpdate,
  filterTrainableIndexedModels,
} from "./trainingProjectSync";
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

export function useTrainingStudioState({
  projectId,
  routeJobId,
  isActiveTab,
  settingsVersion = 0,
  onNavigateRoute,
  appliedSmartDefaultRef,
}: UseTrainingStudioStateParams) {
  const [datasets, setDatasets] = useState<DatasetSummary[]>(
    () => getCachedValue<DatasetSummary[]>(CACHE_KEYS.datasets) ?? [],
  );
  const [presetsData, setPresetsData] = useState<TrainingPresetsResponse | null>(
    () => getCachedValue<TrainingPresetsResponse>(CACHE_KEYS.trainingPresets) ?? null,
  );
  const [indexedModels, setIndexedModels] = useState<IndexedModelInfo[]>(() =>
    filterTrainableIndexedModels(
      getCachedValue<ModelStorageResponse>(CACHE_KEYS.modelStorage)?.models ?? [],
    ),
  );
  const [remoteConfig, setRemoteConfig] = useState<RemoteServerConfigResponse | null>(
    () => getCachedValue<RemoteServerConfigResponse>(CACHE_KEYS.remoteConfig) ?? null,
  );
  const [jobs, setJobs] = useState<TrainingJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(() => routeJobId);
  const [mode, setMode] = useState<"configure" | "monitor">(() =>
    routeJobId ? "monitor" : "configure",
  );

  const [config, setConfig] = useState<TrainingConfig>(() => {
    const initialDs = datasets.find((d) => d.id === projectId);
    return createInitialTrainingConfig(projectId, initialDs);
  });
  const [isRunNameCustom, setIsRunNameCustom] = useState(false);
  const [customPromptsText, setCustomPromptsText] = useState<string | null>(null);
  const [activeTaskPresetId, setActiveTaskPresetId] = useState<TrainingTaskPresetId | null>(null);
  const [activeCommunityPresetId, setActiveCommunityPresetId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<TrainingPreflightResponse | null>(null);
  const [engineRefreshNonce, setEngineRefreshNonce] = useState(0);
  const [editProjectOpen, setEditProjectOpen] = useState(false);

  const selectedJobIdRef = useRef(selectedJobId);
  const isRunNameCustomRef = useRef(isRunNameCustom);
  const datasetsRef = useRef(datasets);
  const jobsRef = useRef(jobs);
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
    isRunNameCustomRef.current = isRunNameCustom;
    datasetsRef.current = datasets;
    jobsRef.current = jobs;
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
    if (needsModelSwitch) {
      setActiveTaskPresetId(null);
      setActiveCommunityPresetId(null);
    }
    setCustomPromptsText(null);
    setIsRunNameCustom(false);
    const nextProjectRunNames = jobs.filter((j) => j.dataset_id === projectId).map((j) => j.name);
    setConfig((prev) =>
      buildProjectSwitchConfigUpdate({
        prev,
        projectId,
        chosenDs: ds,
        models: presetsData?.models ?? [],
        modalityChanged,
        clearPresetOnSwitch: true,
        existingRunNames: nextProjectRunNames,
        preserveCustomName: false,
      }),
    );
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
      setPresetsData((prev) => {
        if (!prev) return prev;
        const next: TrainingPresetsResponse = {
          ...prev,
          ai_toolkit_installed: Boolean(health.installed),
          ai_toolkit_path: health.engine_path ?? null,
          engine_health: health,
        };
        setCachedValue(CACHE_KEYS.trainingPresets, next);
        return next;
      });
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
      preset: EditableCommunityPreset,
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

  const loadAll = useCallback(
    async (options?: { forceCatalog?: boolean }) => {
      const seq = ++loadSeqRef.current;
      const reqProjectId = projectId;
      try {
        const [dsList, presetRes, jobList, storageRes, remoteRes] = await Promise.all([
          fetchWithCache(CACHE_KEYS.datasets, () => api.listDatasets(), { staleMs: 5_000 }),
          fetchWithCache(CACHE_KEYS.trainingPresets, () => api.getTrainingPresets(), {
            force: options?.forceCatalog,
            staleMs: 15_000,
          }),
          api.listTrainingJobs(),
          fetchWithCache(CACHE_KEYS.modelStorage, () => api.getModelStorage(), {
            staleMs: 15_000,
          }).catch(() => null),
          fetchWithCache(CACHE_KEYS.remoteConfig, () => api.getRemoteServerConfig(), {
            staleMs: 15_000,
          }).catch(() => null),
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
          return buildProjectSwitchConfigUpdate({
            prev,
            projectId: reqProjectId,
            chosenDs,
            models: presetRes.models,
            modalityChanged,
            existingRunNames: projectJobList.map((j) => j.name),
            preserveCustomName: isRunNameCustomRef.current,
          });
        });
      } catch {
        // handled globally
      }
    },
    [appliedSmartDefaultRef, onNavigateRoute, projectId],
  );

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
    useCallback(() => {
      void loadAll({ forceCatalog: true });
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
        setCachedValue(CACHE_KEYS.datasets, dsList);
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
          const freshProjectRunNames = jobList
            .filter((j) => j.dataset_id === projectId)
            .map((j) => j.name);
          const nextModality: "image" | "video" = freshDs.modality === "video" ? "video" : "image";
          return {
            ...prev,
            dataset_id: projectId,
            trigger_word: freshDs.trigger_word,
            ...(!isRunNameCustomRef.current
              ? {
                  name: buildDefaultRunName({
                    projectName: freshDs.name,
                    modality: nextModality,
                    existingRunNames: freshProjectRunNames,
                  }),
                }
              : {}),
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

  const handleRunNameChange = useCallback((nextName: string) => {
    setIsRunNameCustom(nextName.trim().length > 0);
    setConfig((prev) => ({ ...prev, name: nextName }));
  }, []);

  const openConfigureMode = useCallback(() => {
    explicitConfigureRef.current = true;
    if (!isRunNameCustomRef.current) {
      const currentDs = datasetsRef.current.find((d) => d.id === projectId);
      const currentModality: "image" | "video" =
        currentDs?.modality === "video" ? "video" : "image";
      const currentRunNames = jobsRef.current
        .filter((j) => j.dataset_id === projectId)
        .map((j) => j.name);
      setConfig((prev) => ({
        ...prev,
        name: buildDefaultRunName({
          projectName: currentDs?.name,
          modality: currentModality,
          existingRunNames: currentRunNames,
        }),
      }));
    }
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
          const updatedModality: "image" | "video" =
            updated.modality === "video" ? "video" : "image";
          const currentRunNames = jobsRef.current
            .filter((j) => j.dataset_id === updated.id)
            .map((j) => j.name);
          setConfig((prev) => ({
            ...prev,
            dataset_id: updated.id,
            trigger_word: updated.trigger_word,
            ...(!isRunNameCustomRef.current
              ? {
                  name: buildDefaultRunName({
                    projectName: updated.name,
                    modality: updatedModality,
                    existingRunNames: currentRunNames,
                  }),
                }
              : {}),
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
    setIsRunNameCustom,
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
    handleRunNameChange,
    handleEngineHealthChanged,
    handleModelStorageUpdated,
    handleJobUpdated,
    applyCommunityPreset,
    openConfigureMode,
    openMonitorJob,
    ...actions,
  };
}
