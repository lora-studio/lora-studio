import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  api,
  type ComparisonItem,
  type TrainingComparisonState,
  type TrainingJob,
} from "@/lib/api";
import { notifyActiveJobsChanged } from "@/lib/app/jobs-events";
import { openJsonEventSource } from "@/lib/runtime/sse";
import { getErrorMessage } from "@/lib/utils";

interface ComparisonStreamEvent {
  type: "snapshot" | "item" | "status" | "log" | "error";
  state?: TrainingComparisonState;
  item?: ComparisonItem;
  completed_items?: number;
  total_items?: number;
  progress?: number;
  status?: TrainingComparisonState["status"];
  message?: string;
  error?: string;
}

export function useTrainingComparison(job: TrainingJob) {
  const [state, setState] = useState<TrainingComparisonState | null>(null);
  const [promptsText, setPromptsText] = useState<string>("");
  const [selectedCheckpoints, setSelectedCheckpoints] = useState<string[]>([]);
  const [includeBase, setIncludeBase] = useState(false);
  const [seed, setSeed] = useState<number>(job.config.seed ?? 42);
  const [sampleSteps, setSampleSteps] = useState<number>(20);
  const [guidanceScale, setGuidanceScale] = useState<number>(7);
  const [numFrames, setNumFrames] = useState<number>(job.config.sample_num_frames ?? 41);
  const [fps, setFps] = useState<number>(job.config.sample_fps ?? 16);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [streamNonce, setStreamNonce] = useState(0);
  const hydratedRef = useRef(false);
  const mountedRef = useRef(true);
  const jobIdRef = useRef(job.id);

  useEffect(() => {
    jobIdRef.current = job.id;
  }, [job.id]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hydrateFormFromState = useCallback((next: TrainingComparisonState) => {
    setPromptsText((next.prompts ?? []).join("\n"));
    if (next.checkpoint_filenames && next.checkpoint_filenames.length > 0) {
      setSelectedCheckpoints(next.checkpoint_filenames);
    }
    setIncludeBase(Boolean(next.include_base));
    setSeed(next.seed ?? 42);
    if (next.sample_steps) setSampleSteps(next.sample_steps);
    if (next.guidance_scale !== null && next.guidance_scale !== undefined) {
      setGuidanceScale(next.guidance_scale);
    }
    if (next.num_frames) setNumFrames(next.num_frames);
    if (next.fps) setFps(next.fps);
  }, []);

  useEffect(() => {
    let cancelled = false;
    hydratedRef.current = false;
    void api
      .getTrainingComparison(job.id)
      .then((res) => {
        if (cancelled) return;
        setState(res);
        if (!hydratedRef.current) {
          hydratedRef.current = true;
          hydrateFormFromState(res);
        }
        if (res.status === "running") {
          setStreamNonce((n) => n + 1);
        }
      })
      .catch(() => {
        // leave empty on transient error
      });
    return () => {
      cancelled = true;
    };
  }, [hydrateFormFromState, job.id]);

  // Ensure default selected checkpoints tracks newly discovered checkpoints when empty
  const [prevCkptKey, setPrevCkptKey] = useState("");
  const ckptKey = (job.checkpoints ?? []).map((c) => c.filename).join("|");
  if (ckptKey !== prevCkptKey) {
    setPrevCkptKey(ckptKey);
    const available = new Set((job.checkpoints ?? []).map((c) => c.filename));
    const filtered = selectedCheckpoints.filter((name) => available.has(name));
    if (filtered.length === 0 && available.size > 0) {
      setSelectedCheckpoints([...available]);
    } else if (filtered.length !== selectedCheckpoints.length) {
      setSelectedCheckpoints(filtered);
    }
  }

  const isRunning = state?.status === "running";

  useEffect(() => {
    if (!isRunning && streamNonce === 0) return;
    if (state?.status !== "running") return;
    const targetJobId = job.id;
    let cancelled = false;
    let fallbackTimer: number | null = null;
    let handle: ReturnType<typeof openJsonEventSource<ComparisonStreamEvent>> | null = null;

    const clearFallbackTimer = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const syncComparison = () => {
      void api
        .getTrainingComparison(targetJobId)
        .then((fresh) => {
          if (cancelled || !mountedRef.current || jobIdRef.current !== targetJobId) return;
          setState(fresh);
          if (fresh.status !== "running") {
            clearFallbackTimer();
            handle?.close();
            notifyActiveJobsChanged();
          }
        })
        .catch(() => {});
    };

    handle = openJsonEventSource<ComparisonStreamEvent>(
      `/api/training/jobs/${targetJobId}/compare/stream`,
      {
        reconnect: {
          maxRetries: 8,
          baseDelayMs: 1000,
          maxDelayMs: 5000,
          onReconnectExhausted: () => {
            if (cancelled || fallbackTimer !== null) return;
            fallbackTimer = window.setInterval(syncComparison, 3000);
            syncComparison();
          },
        },
        onMessage: (msg, current) => {
          if (msg.type === "snapshot" && msg.state) {
            setState(msg.state);
            if (msg.state.status !== "running") {
              clearFallbackTimer();
              current.close();
              notifyActiveJobsChanged();
            }
          } else if (msg.type === "error") {
            clearFallbackTimer();
            current.close();
          } else if (msg.type === "item" && msg.item) {
            const updatedItem = msg.item;
            setState((prev) => {
              if (!prev) return prev;
              const nextItems = (prev.items ?? []).map((it) =>
                it.id === updatedItem.id ? updatedItem : it,
              );
              return {
                ...prev,
                items: nextItems,
                completed_items: msg.completed_items ?? prev.completed_items,
                total_items: msg.total_items ?? prev.total_items,
                progress: msg.progress ?? prev.progress,
                message: msg.message ?? prev.message,
              };
            });
          } else if (msg.type === "status" && msg.status) {
            const nextStatus = msg.status;
            const isTerminal =
              nextStatus === "completed" || nextStatus === "stopped" || nextStatus === "failed";
            if (isTerminal) {
              clearFallbackTimer();
              setState((prev) =>
                prev
                  ? {
                      ...prev,
                      status: nextStatus,
                      message: msg.message ?? prev.message,
                      error: msg.error ?? prev.error,
                    }
                  : prev,
              );
              notifyActiveJobsChanged();
              current.close();
            }
            syncComparison();
          }
        },
        onError: () => {
          syncComparison();
        },
      },
    );

    return () => {
      cancelled = true;
      clearFallbackTimer();
      handle?.close();
    };
  }, [isRunning, job.id, state?.status, streamNonce]);

  const toggleCheckpoint = useCallback((filename: string) => {
    setSelectedCheckpoints((prev) =>
      prev.includes(filename) ? prev.filter((f) => f !== filename) : [...prev, filename],
    );
  }, []);

  const handleResetPrompts = useCallback(() => {
    const raw = (job.config.sample_prompts ?? []).filter((p) => p.trim().length > 0);
    const tw = (job.config.trigger_word ?? "").trim();
    const formatted = raw.map((p) =>
      tw && !p.toLowerCase().includes(tw.toLowerCase()) ? `${tw}, ${p}` : p,
    );
    setPromptsText(formatted.join("\n"));
  }, [job.config.sample_prompts, job.config.trigger_word]);

  const handleGenerate = useCallback(async () => {
    const prompts = promptsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (prompts.length === 0) {
      toast.error("Enter at least one prompt before generating previews.");
      return;
    }
    if (!includeBase && selectedCheckpoints.length === 0) {
      toast.error("Select at least one checkpoint or include Base (No LoRA).");
      return;
    }
    const reqJobId = job.id;
    setStarting(true);
    try {
      const next = await api.startTrainingComparison(reqJobId, {
        prompts,
        checkpoint_filenames: selectedCheckpoints,
        include_base: includeBase,
        seed,
        sample_steps: sampleSteps,
        guidance_scale: guidanceScale,
        num_frames: numFrames,
        fps,
      });
      if (mountedRef.current && jobIdRef.current === reqJobId) {
        setState(next);
        setStreamNonce((n) => n + 1);
      }
      notifyActiveJobsChanged();
      toast.info("Generating checkpoint comparison previews...");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to start comparison"));
    } finally {
      if (mountedRef.current) setStarting(false);
    }
  }, [
    fps,
    guidanceScale,
    includeBase,
    job.id,
    numFrames,
    promptsText,
    sampleSteps,
    seed,
    selectedCheckpoints,
  ]);

  const handleStop = useCallback(async () => {
    const reqJobId = job.id;
    setStopping(true);
    try {
      const next = await api.stopTrainingComparison(reqJobId);
      if (mountedRef.current && jobIdRef.current === reqJobId) {
        setState(next);
      }
      notifyActiveJobsChanged();
      toast.info("Stopped checkpoint comparison.");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to stop comparison"));
    } finally {
      if (mountedRef.current) setStopping(false);
    }
  }, [job.id]);

  return {
    state,
    promptsText,
    setPromptsText,
    selectedCheckpoints,
    setSelectedCheckpoints,
    toggleCheckpoint,
    includeBase,
    setIncludeBase,
    seed,
    setSeed,
    sampleSteps,
    setSampleSteps,
    guidanceScale,
    setGuidanceScale,
    numFrames,
    setNumFrames,
    fps,
    setFps,
    starting,
    stopping,
    isRunning,
    handleGenerate,
    handleStop,
    handleResetPrompts,
  };
}
