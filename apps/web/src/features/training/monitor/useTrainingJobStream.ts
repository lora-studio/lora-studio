import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type TrainingJob } from "@/lib/api";
import { notifyActiveJobsChanged, notifyProjectSummaryChanged } from "@/lib/app/jobs-events";
import { openJsonEventSource } from "@/lib/runtime/sse";
import { getErrorMessage } from "@/lib/utils";
import { applyStreamMetric, type TrainingStreamMessage } from "./trainingMonitorHelpers";

function isTerminalTrainingStatus(status?: TrainingJob["status"]): boolean {
  return status === "completed" || status === "stopped" || status === "failed";
}

export function useTrainingJobStream(
  initialJob: TrainingJob,
  onJobUpdated: (job: TrainingJob) => void,
) {
  const [liveJob, setLiveJob] = useState<TrainingJob>(initialJob);
  const [logs, setLogs] = useState<string[]>([]);
  const [stopping, setStopping] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [streamNonce, setStreamNonce] = useState(0);
  const onJobUpdatedRef = useRef(onJobUpdated);
  const mountedRef = useRef(true);
  const stoppingRef = useRef(false);
  const resumingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const lastJobIdRef = useRef(initialJob.id);
  const prevStatusRef = useRef(initialJob.status);
  const prevHasArtifactRef = useRef(initialJob.has_artifact);
  const datasetIdRef = useRef(initialJob.dataset_id);

  useEffect(() => {
    onJobUpdatedRef.current = onJobUpdated;
    datasetIdRef.current = initialJob.dataset_id;
    if (initialJob.id !== lastJobIdRef.current) {
      lastJobIdRef.current = initialJob.id;
      prevStatusRef.current = initialJob.status;
      prevHasArtifactRef.current = initialJob.has_artifact;
    }
  });

  useEffect(() => {
    let cancelled = false;
    let fallbackTimer: number | null = null;

    const clearFallbackTimer = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    let handle: ReturnType<typeof openJsonEventSource<TrainingStreamMessage>> | null = null;

    const syncJobFromApi = () => {
      void api
        .getTrainingJob(initialJob.id)
        .then((fresh) => {
          if (cancelled) return;
          const statusChanged =
            fresh.status !== prevStatusRef.current ||
            fresh.has_artifact !== prevHasArtifactRef.current;
          prevStatusRef.current = fresh.status;
          prevHasArtifactRef.current = fresh.has_artifact;
          setLiveJob(fresh);
          onJobUpdatedRef.current(fresh);
          if (isTerminalTrainingStatus(fresh.status)) {
            clearFallbackTimer();
            handle?.close();
          }
          if (statusChanged || isTerminalTrainingStatus(fresh.status)) {
            notifyActiveJobsChanged();
            notifyProjectSummaryChanged(fresh.dataset_id);
          }
        })
        .catch(() => {
          if (cancelled) return;
          notifyActiveJobsChanged();
          notifyProjectSummaryChanged(datasetIdRef.current);
        });
    };

    const startFallbackPoll = () => {
      if (cancelled || fallbackTimer !== null) return;
      fallbackTimer = window.setInterval(() => {
        if (!cancelled) syncJobFromApi();
      }, 4000);
      syncJobFromApi();
    };

    handle = openJsonEventSource<TrainingStreamMessage>(
      `/api/training/jobs/${initialJob.id}/stream`,
      {
        reconnect: {
          maxRetries: 8,
          baseDelayMs: 1000,
          maxDelayMs: 5000,
          onReconnectExhausted: startFallbackPoll,
        },
        onMessage: (msg, current) => {
          if (msg.type === "snapshot" && msg.job) {
            setLiveJob(msg.job);
            if (msg.logs) setLogs(msg.logs);
            onJobUpdatedRef.current(msg.job);
            const statusChanged =
              msg.job.status !== prevStatusRef.current ||
              msg.job.has_artifact !== prevHasArtifactRef.current;
            if (statusChanged) {
              prevStatusRef.current = msg.job.status;
              prevHasArtifactRef.current = msg.job.has_artifact;
              notifyProjectSummaryChanged(msg.job.dataset_id);
            }
            if (isTerminalTrainingStatus(msg.job.status)) {
              clearFallbackTimer();
              current.close();
              if (statusChanged) notifyActiveJobsChanged();
            }
          } else if (msg.type === "error") {
            clearFallbackTimer();
            current.close();
          } else if (msg.type === "log" && msg.line) {
            const line = msg.line;
            const replaceLast = Boolean(msg.replace_last);
            setLogs((prev) => {
              if (replaceLast && prev.length > 0) {
                return [...prev.slice(0, -1), line];
              }
              return [...prev.slice(-300), line];
            });
          } else if (msg.type === "phase" && msg.phase) {
            setLiveJob((prev) => ({
              ...prev,
              phase: msg.phase,
              phase_message: msg.phase_message ?? null,
              phase_progress: msg.phase_progress ?? null,
            }));
          } else if (msg.type === "metric" && msg.metric) {
            setLiveJob((prev) => applyStreamMetric(prev, msg));
          } else if (msg.type === "sample" && msg.sample) {
            const sample = msg.sample;
            setLiveJob((prev) => {
              const existing = prev.samples ?? [];
              if (existing.some((s) => s.filename === sample.filename)) return prev;
              return { ...prev, samples: [...existing, sample] };
            });
          } else if (msg.type === "status" && msg.status) {
            const nextStatus = msg.status;
            if (isTerminalTrainingStatus(nextStatus)) {
              clearFallbackTimer();
              prevStatusRef.current = nextStatus;
              setLiveJob((prev) => ({
                ...prev,
                status: nextStatus,
                error_message: msg.error ?? prev.error_message,
              }));
              current.close();
            }
            syncJobFromApi();
          }
        },
        onError: () => {
          syncJobFromApi();
        },
      },
    );

    return () => {
      cancelled = true;
      clearFallbackTimer();
      handle?.close();
    };
  }, [initialJob.id, streamNonce]);

  const handleStop = async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setStopping(true);
    try {
      const updated = await api.stopTrainingJob(liveJob.id);
      if (mountedRef.current) {
        setLiveJob(updated);
        onJobUpdatedRef.current(updated);
      }
      notifyActiveJobsChanged();
      notifyProjectSummaryChanged(updated.dataset_id);
      toast.info(`Stopped training run "${liveJob.name}"`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to stop training job"));
    } finally {
      stoppingRef.current = false;
      if (mountedRef.current) setStopping(false);
    }
  };

  const handleResume = async () => {
    if (resumingRef.current) return;
    resumingRef.current = true;
    setResuming(true);
    try {
      const restarted = await api.resumeTrainingJob(liveJob.id);
      if (mountedRef.current) {
        setLogs([]);
        setLiveJob(restarted);
        onJobUpdatedRef.current(restarted);
        setStreamNonce((n) => n + 1);
      }
      notifyActiveJobsChanged();
      notifyProjectSummaryChanged(restarted.dataset_id);
      toast.success(
        liveJob.has_artifact
          ? `Resumed training run "${restarted.name}"`
          : `Restarted training run "${restarted.name}"`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to restart training job");
    } finally {
      resumingRef.current = false;
      if (mountedRef.current) setResuming(false);
    }
  };

  return {
    liveJob,
    setLiveJob,
    logs,
    stopping,
    resuming,
    handleStop,
    handleResume,
  };
}
