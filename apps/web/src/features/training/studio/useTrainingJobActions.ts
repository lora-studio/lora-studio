import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import type { TrainingQuickFix } from "@/features/training/studio/TrainingTroubleshootingCard";
import {
  api,
  type TrainingConfig,
  type TrainingJob,
  type TrainingPreflightCheck,
  type TrainingPresetsResponse,
  type YamlPreviewResponse,
} from "@/lib/api";
import { notifyActiveJobsChanged, notifyProjectSummaryChanged } from "@/lib/app/jobs-events";
import { CACHE_KEYS, invalidateCache } from "@/lib/app/query-cache";
import { projectRoute, type StudioRoute } from "@/lib/app/router";
import { buildFinalTrainingConfig, buildQuickFixResult } from "./trainingConfigHelpers";
import { incrementRunNameVersion } from "./trainingProjectSync";
import type { TrainingTaskPresetId } from "./trainingTaskPresets";

interface UseTrainingJobActionsParams {
  projectId: string;
  projectTriggerWord: string;
  setConfig: Dispatch<SetStateAction<TrainingConfig>>;
  setIsRunNameCustom: Dispatch<SetStateAction<boolean>>;
  effectivePromptsText: string;
  setCustomPromptsText: Dispatch<SetStateAction<string | null>>;
  presetsData: TrainingPresetsResponse | null;
  selectedJobId: string | null;
  setJobs: Dispatch<SetStateAction<TrainingJob[]>>;
  setActiveTaskPresetId: Dispatch<SetStateAction<TrainingTaskPresetId | null>>;
  setActiveCommunityPresetId: Dispatch<SetStateAction<string | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  appliedSmartDefaultRef: RefObject<boolean>;
  openConfigureMode: () => void;
  openMonitorJob: (jobId: string) => void;
  onNavigateRoute: (route: StudioRoute, options?: { replace?: boolean }) => void;
}

export function useTrainingJobActions({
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
}: UseTrainingJobActionsParams) {
  const [yamlPreview, setYamlPreview] = useState<YamlPreviewResponse | null>(null);
  const [yamlOpen, setYamlOpen] = useState(false);
  const [previewingYaml, setPreviewingYaml] = useState(false);
  const [deleteJobTarget, setDeleteJobTarget] = useState<TrainingJob | null>(null);
  const [starting, setStarting] = useState(false);

  const mountedRef = useRef(true);
  const activeProjectIdRef = useRef(projectId);
  const yamlPreviewSeqRef = useRef(0);
  const startingRef = useRef(false);

  useEffect(() => {
    activeProjectIdRef.current = projectId;
  }, [projectId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      yamlPreviewSeqRef.current += 1;
    };
  }, []);

  const handleEditJobConfig = useCallback(
    (sourceJob: TrainingJob) => {
      appliedSmartDefaultRef.current = true;
      setActiveTaskPresetId(null);
      setActiveCommunityPresetId(null);
      setIsRunNameCustom(true);
      setConfig({
        ...sourceJob.config,
        dataset_id: projectId,
        trigger_word: projectTriggerWord,
        name:
          sourceJob.status === "completed"
            ? incrementRunNameVersion(sourceJob.config.name)
            : sourceJob.config.name,
      });
      setCustomPromptsText((sourceJob.config.sample_prompts ?? []).join("\n"));
      setError(null);
      openConfigureMode();
      toast.info(`Loaded configuration from "${sourceJob.name}"`);
    },
    [
      appliedSmartDefaultRef,
      openConfigureMode,
      projectId,
      projectTriggerWord,
      setActiveCommunityPresetId,
      setActiveTaskPresetId,
      setConfig,
      setCustomPromptsText,
      setError,
      setIsRunNameCustom,
    ],
  );

  const handleApplyQuickFix = useCallback(
    (sourceJob: TrainingJob, fix: TrainingQuickFix) => {
      if (fix === "repair_engine") {
        openConfigureMode();
        toast.info("Use the Training Engine card at the top to install or repair ai-toolkit");
        return;
      }
      const next = buildQuickFixResult(sourceJob, fix, presetsData);
      setActiveTaskPresetId(null);
      setActiveCommunityPresetId(null);
      setIsRunNameCustom(true);
      setConfig({
        ...next.config,
        preset_id: null,
        dataset_id: projectId,
        trigger_word: projectTriggerWord,
      });
      setCustomPromptsText((sourceJob.config.sample_prompts ?? []).join("\n"));
      setError(null);
      openConfigureMode();
      toast.success(next.message);
    },
    [
      openConfigureMode,
      presetsData,
      projectId,
      projectTriggerWord,
      setActiveCommunityPresetId,
      setActiveTaskPresetId,
      setConfig,
      setCustomPromptsText,
      setError,
      setIsRunNameCustom,
    ],
  );

  const handlePreflightAction = useCallback(
    (action: NonNullable<TrainingPreflightCheck["action"]>) => {
      if (action === "open_dataset") {
        onNavigateRoute(projectRoute(projectId, "data"));
      } else if (action === "switch_sdxl") {
        const sdxlMeta = (presetsData?.models ?? []).find((m) => m.id === "sdxl");
        setConfig((prev) => ({
          ...prev,
          base_model: "sdxl",
          resolution: [512, 768],
          steps: sdxlMeta?.default_steps ?? prev.steps,
        }));
        toast.success("Switched base model to SDXL 1.0 Base");
      } else if (action === "enable_low_vram") {
        setActiveTaskPresetId(null);
        setActiveCommunityPresetId(null);
        const lowPreset = presetsData?.presets.find((p) => p.id === "8gb");
        setConfig((prev) => ({
          ...prev,
          ...(lowPreset?.overrides ?? {
            quantize: true,
            low_vram: true,
            gradient_checkpointing: true,
            resolution: [512],
          }),
          preset_id: null,
        }));
        toast.success("Applied Low-VRAM safe overrides");
      } else if (action === "install_engine") {
        toast.info("Click 'Install ai-toolkit' in the Training Engine banner above");
      }
    },
    [
      onNavigateRoute,
      presetsData,
      projectId,
      setActiveCommunityPresetId,
      setActiveTaskPresetId,
      setConfig,
    ],
  );

  const handlePreviewYaml = async (effectiveConfig: TrainingConfig) => {
    const seq = ++yamlPreviewSeqRef.current;
    const reqProjectId = projectId;
    setError(null);
    setPreviewingYaml(true);
    try {
      const res = await api.previewTrainingYaml(
        buildFinalTrainingConfig(effectiveConfig, effectivePromptsText),
      );
      if (
        !mountedRef.current ||
        seq !== yamlPreviewSeqRef.current ||
        activeProjectIdRef.current !== reqProjectId
      ) {
        return;
      }
      setYamlPreview(res);
      setYamlOpen(true);
    } catch (err) {
      if (
        !mountedRef.current ||
        seq !== yamlPreviewSeqRef.current ||
        activeProjectIdRef.current !== reqProjectId
      ) {
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to generate YAML preview");
    } finally {
      if (mountedRef.current && seq === yamlPreviewSeqRef.current) {
        setPreviewingYaml(false);
      }
    }
  };

  const handleStartTraining = async (e: React.FormEvent, effectiveConfig: TrainingConfig) => {
    e.preventDefault();
    if (startingRef.current) return;
    setError(null);
    if (!effectiveConfig.dataset_id) {
      setError("Select a dataset with at least one image first.");
      return;
    }
    const reqProjectId = projectId;
    startingRef.current = true;
    setStarting(true);
    try {
      const job = await api.startTrainingJob(
        buildFinalTrainingConfig(effectiveConfig, effectivePromptsText),
      );
      if (mountedRef.current) {
        setJobs((prev) => [job, ...prev]);
        setIsRunNameCustom(false);
        if (activeProjectIdRef.current === reqProjectId) {
          openMonitorJob(job.id);
        }
      }
      notifyActiveJobsChanged();
      notifyProjectSummaryChanged(reqProjectId);
      toast.success(`Started training run "${job.name}"`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to launch training job";
      if (mountedRef.current && activeProjectIdRef.current === reqProjectId) {
        setError(msg);
      }
      toast.error(msg);
    } finally {
      startingRef.current = false;
      if (mountedRef.current) {
        setStarting(false);
      }
    }
  };

  const handleConfirmDeleteJob = async () => {
    if (!deleteJobTarget) return;
    const target = deleteJobTarget;
    setDeleteJobTarget(null);
    try {
      await api.deleteTrainingJob(target.id);
      setJobs((prev) => prev.filter((j) => j.id !== target.id));
      if (selectedJobId === target.id) {
        openConfigureMode();
      }
      notifyActiveJobsChanged();
      notifyProjectSummaryChanged(projectId);
      invalidateCache(CACHE_KEYS.storageOverview);
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      toast.success(`Deleted training run "${target.name}"`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Cannot delete job";
      setError(msg);
      toast.error(msg);
    }
  };

  return {
    yamlPreview,
    yamlOpen,
    setYamlOpen,
    previewingYaml,
    deleteJobTarget,
    setDeleteJobTarget,
    starting,
    handleEditJobConfig,
    handleApplyQuickFix,
    handlePreflightAction,
    handlePreviewYaml,
    handleStartTraining,
    handleConfirmDeleteJob,
  };
}
