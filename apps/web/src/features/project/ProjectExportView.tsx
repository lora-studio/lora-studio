import { cn } from "cn";
import { Download, Flame, Package, PackageCheck, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ModalityBadge } from "@/components/ModalityBadge";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { SkeletonRegion } from "@/components/SkeletonRegion";
import { ExportDatasetModal } from "@/features/dataset/export/ExportDatasetModal";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import { useRetainedValue } from "@/hooks/useRetainedValue";
import {
  api,
  type DatasetAnalyticsResponse,
  type DatasetItem,
  type DatasetSummary,
  resolveApiUrl,
  type SampleImage,
  type TrainingJob,
} from "@/lib/api";
import {
  PROJECT_SUMMARY_CHANGED_EVENT,
  type ProjectSummaryChangedDetail,
} from "@/lib/app/jobs-events";
import { CACHE_KEYS, fetchWithCache, getCachedValue } from "@/lib/app/query-cache";
import { getModalityTheme } from "@/lib/theme/modality-theme";

function sortProjectJobs(allJobs: TrainingJob[], projectId: string): TrainingJob[] {
  return allJobs
    .filter((j) => j.dataset_id === projectId)
    .sort((a, b) => {
      const aArt = a.has_artifact ? 1 : 0;
      const bArt = b.has_artifact ? 1 : 0;
      if (aArt !== bArt) return bArt - aArt;
      return b.created_at.localeCompare(a.created_at);
    });
}

function ExportRunsSkeleton() {
  return (
    <SkeletonRegion label="Loading project runs..." className="space-y-4">
      {[0, 1].map((idx) => (
        <Card key={idx}>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Skeleton className="h-5 w-44" />
                  <Skeleton className="h-5 w-20 rounded-full" />
                </div>
                <Skeleton className="h-4 w-64 max-w-full" />
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Skeleton className="h-7 w-24 rounded-lg" />
                <Skeleton className="h-7 w-40 rounded-lg" />
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[0, 1, 2, 3].map((thumb) => (
                <div
                  key={thumb}
                  className="overflow-hidden rounded-lg border border-border/80 bg-muted/30"
                >
                  <Skeleton className="aspect-square w-full rounded-none" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ))}
    </SkeletonRegion>
  );
}

interface ProjectExportViewProps {
  projectId: string;
  project: DatasetSummary | null;
  onOpenTrainStep: (jobId?: string | null) => void;
  onProjectRefresh?: () => void;
}

export function ProjectExportView({
  projectId,
  project,
  onOpenTrainStep,
  onProjectRefresh,
}: ProjectExportViewProps) {
  const [jobs, setJobs] = useState<TrainingJob[]>(
    () => getCachedValue<TrainingJob[]>(CACHE_KEYS.projectExportJobs(projectId)) ?? [],
  );
  const [loadedProject, setLoadedProject] = useState<DatasetSummary | null>(project);
  const [loading, setLoading] = useState(
    () => !getCachedValue(CACHE_KEYS.projectExportJobs(projectId)),
  );
  const showRunsSkeleton = useDelayedPending(loading && jobs.length === 0);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);
  const [exportItems, setExportItems] = useState<DatasetItem[]>([]);
  const [exportAnalytics, setExportAnalytics] = useState<DatasetAnalyticsResponse | null>(null);
  const [previewSample, setPreviewSample] = useState<{
    jobName: string;
    sample: SampleImage;
  } | null>(null);
  const displayPreviewSample = useRetainedValue(previewSample);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const activeProjectIdRef = useRef(projectId);

  useEffect(() => {
    activeProjectIdRef.current = projectId;
  }, [projectId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const handleOpenExport = async () => {
    if (exportLoading) return;
    const reqProjectId = projectId;
    setExportLoading(true);
    try {
      const [itemList, analyticsData] = await Promise.all([
        api.listItems(reqProjectId),
        api.getDatasetAnalytics(reqProjectId).catch(() => null),
      ]);
      if (!mountedRef.current || activeProjectIdRef.current !== reqProjectId) return;
      setExportItems(itemList);
      setExportAnalytics(analyticsData);
      setExportOpen(true);
    } catch (err) {
      if (mountedRef.current) {
        toast.error(err instanceof Error ? err.message : "Failed to load dataset items for export");
      }
    } finally {
      if (mountedRef.current) setExportLoading(false);
    }
  };

  const resolvedProject = project ?? (loadedProject?.id === projectId ? loadedProject : null);
  const modalityTheme = getModalityTheme(resolvedProject?.modality);

  const loadData = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const reqProjectId = projectId;
    setLoading(true);
    try {
      const [filtered, ds] = await Promise.all([
        fetchWithCache(
          CACHE_KEYS.projectExportJobs(reqProjectId),
          () => api.listTrainingJobs().then((all) => sortProjectJobs(all, reqProjectId)),
          { force: true },
        ),
        api.getDataset(reqProjectId).catch(() => null),
      ]);
      if (
        !mountedRef.current ||
        seq !== loadSeqRef.current ||
        activeProjectIdRef.current !== reqProjectId
      ) {
        return;
      }
      setJobs(filtered);
      if (ds) setLoadedProject(ds);
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [projectId]);

  useEffect(() => {
    const seq = ++loadSeqRef.current;
    const reqProjectId = projectId;
    void (async () => {
      try {
        const [filtered, ds] = await Promise.all([
          fetchWithCache(
            CACHE_KEYS.projectExportJobs(reqProjectId),
            () => api.listTrainingJobs().then((all) => sortProjectJobs(all, reqProjectId)),
            { staleMs: 10_000 },
          ),
          api.getDataset(reqProjectId).catch(() => null),
        ]);
        if (
          !mountedRef.current ||
          seq !== loadSeqRef.current ||
          activeProjectIdRef.current !== reqProjectId
        ) {
          return;
        }
        setJobs(filtered);
        if (ds) setLoadedProject(ds);
      } finally {
        if (mountedRef.current && seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    })();
    return () => {
      loadSeqRef.current += 1;
    };
  }, [projectId]);

  useEffect(() => {
    const handleProjectSummaryChanged = (event: Event) => {
      const changedProjectId = (event as CustomEvent<ProjectSummaryChangedDetail>).detail
        ?.projectId;
      if (!changedProjectId || changedProjectId === projectId) {
        void loadData();
      }
    };
    window.addEventListener(PROJECT_SUMMARY_CHANGED_EVENT, handleProjectSummaryChanged);
    return () => {
      window.removeEventListener(PROJECT_SUMMARY_CHANGED_EVENT, handleProjectSummaryChanged);
    };
  }, [projectId, loadData]);

  const artifactOrSampleJobs = jobs.filter(
    (j) => j.has_artifact || (j.samples && j.samples.length > 0),
  );
  const activeCount = Math.max(
    0,
    (resolvedProject?.item_count ?? 0) - (resolvedProject?.excluded_count ?? 0),
  );

  return (
    <ScrollArea className="h-full">
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight">Test &amp; Export</h1>
              <ModalityBadge modality={resolvedProject?.modality} />
              {resolvedProject?.trigger_word && (
                <Badge variant="secondary" className="h-5 px-1.5 font-mono text-[10px]">
                  {resolvedProject.trigger_word}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Review validation samples, download trained <code>.safetensors</code> checkpoints, or
              export the curated dataset package for{" "}
              <span className="font-medium text-foreground">
                {resolvedProject?.name ?? "this project"}
              </span>
              .
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => {
              void loadData();
              onProjectRefresh?.();
            }}
          >
            {loading ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" />}
            Refresh
          </Button>
        </div>

        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <PackageCheck className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Trained LoRA Artifacts &amp; Samples</h2>
          </div>

          {loading && jobs.length === 0 ? (
            showRunsSkeleton ? (
              <ExportRunsSkeleton />
            ) : (
              <div className="h-36" />
            )
          ) : artifactOrSampleJobs.length === 0 ? (
            <Card>
              <CardContent className="py-6">
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Flame />
                    </EmptyMedia>
                    <EmptyTitle>No trained LoRA artifacts yet</EmptyTitle>
                    <EmptyDescription>
                      Launch a training run in step 3 to generate validation sample previews and an
                      exportable <code>.safetensors</code> weight file.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button type="button" size="sm" onClick={() => onOpenTrainStep(null)}>
                      <Flame className="size-3.5" />
                      Go to 3. Train →
                    </Button>
                  </EmptyContent>
                </Empty>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {artifactOrSampleJobs.map((job) => (
                <Card key={job.id}>
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="truncate text-sm">{job.name}</CardTitle>
                          <Badge
                            variant={job.status === "failed" ? "destructive" : "secondary"}
                            className={cn(
                              "h-5 px-1.5 text-[10px] uppercase",
                              job.status === "completed" &&
                                "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                              job.status === "running" &&
                                "bg-sky-500/15 text-sky-700 dark:text-sky-300",
                            )}
                          >
                            {job.status}
                          </Badge>
                        </div>
                        <CardDescription className="text-xs tabular-nums">
                          {job.base_model} · Rank {job.config.lora_rank}/{job.config.lora_alpha} ·{" "}
                          {job.current_step}/{job.total_steps} steps
                          {job.last_loss !== null && job.last_loss !== undefined
                            ? ` · loss ${job.last_loss.toFixed(4)}`
                            : ""}
                        </CardDescription>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onOpenTrainStep(job.id)}
                        >
                          Inspect Run
                        </Button>
                        {job.has_artifact && (
                          <a
                            href={resolveApiUrl(`/api/training/jobs/${job.id}/export`)}
                            download={job.artifact_filename ?? `${job.name}.safetensors`}
                            className={cn(
                              buttonVariants({ size: "sm" }),
                              "bg-emerald-600 text-white hover:bg-emerald-500",
                            )}
                          >
                            <Download className="size-3.5" />
                            Download .safetensors
                          </a>
                        )}
                      </div>
                    </div>
                  </CardHeader>

                  {job.samples && job.samples.length > 0 && (
                    <CardContent className="pt-0">
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        {job.samples.slice(0, 8).map((sample) => (
                          <button
                            key={sample.filename}
                            type="button"
                            onClick={() => setPreviewSample({ jobName: job.name, sample })}
                            className="group relative cursor-pointer overflow-hidden rounded-lg border border-border/80 bg-muted/30 text-left transition hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          >
                            <img
                              src={resolveApiUrl(sample.url)}
                              alt={`${job.name} sample${sample.step !== null && sample.step !== undefined ? ` step ${sample.step}` : ""}`}
                              className="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-105"
                              loading="lazy"
                            />
                            {sample.step !== null && sample.step !== undefined && (
                              <span className="absolute right-1.5 bottom-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white backdrop-blur-xs">
                                Step {sample.step}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </CardContent>
                  )}
                </Card>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Package className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Dataset Export Package</h2>
          </div>

          <Card size="sm">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3.5">
              <div className="space-y-0.5">
                <div className="text-xs font-medium text-foreground">
                  {resolvedProject?.name ?? "Project Dataset"}
                </div>
                <div className="text-[11px] tabular-nums text-muted-foreground">
                  {activeCount} active {modalityTheme.itemUnitPlural} ·{" "}
                  {resolvedProject?.tagged_count ?? 0} captioned ·{" "}
                  {resolvedProject?.target_resolution ?? 1024}px
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!resolvedProject || activeCount === 0 || exportLoading}
                onClick={() => void handleOpenExport()}
              >
                {exportLoading ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <Download className="size-3.5" />
                )}
                Export Dataset Package
              </Button>
            </CardContent>
          </Card>
        </section>
      </div>

      {resolvedProject && (
        <ExportDatasetModal
          open={exportOpen}
          dataset={resolvedProject}
          items={exportItems}
          analytics={exportAnalytics}
          selectedIds={[]}
          onClose={() => setExportOpen(false)}
        />
      )}

      <Dialog
        open={Boolean(previewSample)}
        onOpenChange={(open) => {
          if (!open) setPreviewSample(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          {displayPreviewSample && (
            <>
              <DialogHeader>
                <DialogTitle className="truncate text-sm">
                  {displayPreviewSample.jobName}
                </DialogTitle>
                <DialogDescription className="truncate text-xs tabular-nums">
                  {displayPreviewSample.sample.filename}
                  {displayPreviewSample.sample.step !== null &&
                  displayPreviewSample.sample.step !== undefined
                    ? ` · Step ${displayPreviewSample.sample.step}`
                    : ""}
                </DialogDescription>
              </DialogHeader>
              <div className="overflow-hidden rounded-lg border bg-black/50">
                <img
                  src={resolveApiUrl(displayPreviewSample.sample.url)}
                  alt={displayPreviewSample.sample.filename}
                  className="max-h-[70dvh] w-full object-contain"
                />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </ScrollArea>
  );
}
