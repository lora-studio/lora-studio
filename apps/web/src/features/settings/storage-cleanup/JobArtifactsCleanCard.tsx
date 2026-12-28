import { Archive, ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import type {
  CleanableJobArtifactItem,
  CleanJobArtifactsRequest,
  StorageOverviewSummary,
} from "@/lib/api";
import { formatFileSize } from "@/lib/format";

interface JobArtifactsCleanCardProps {
  jobs: CleanableJobArtifactItem[];
  summary: StorageOverviewSummary;
  busy: boolean;
  onClean: (req: CleanJobArtifactsRequest) => Promise<void>;
}

export function JobArtifactsCleanCard({
  jobs,
  summary,
  busy,
  onClean,
}: JobArtifactsCleanCardProps) {
  const [includeExports, setIncludeExports] = useState(summary.reclaimable_job_exports_bytes > 0);
  const [includeIntermediate, setIncludeIntermediate] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const exportBytes = summary.reclaimable_job_exports_bytes;
  const intermediateBytes = summary.reclaimable_intermediate_checkpoints_bytes;
  const totalBytes = exportBytes + intermediateBytes;

  const selectedBytes =
    (includeExports ? exportBytes : 0) + (includeIntermediate ? intermediateBytes : 0);
  const canClean =
    (includeExports && exportBytes > 0) || (includeIntermediate && intermediateBytes > 0);

  const handleConfirm = async () => {
    setConfirmOpen(false);
    await onClean({
      include_dataset_exports: includeExports,
      include_intermediate_checkpoints: includeIntermediate,
    });
  };

  return (
    <>
      <Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <FieldTitle className="flex items-center gap-1.5 text-xs">
              <Archive className="size-3.5 text-muted-foreground" />
              Completed Run Artifacts
            </FieldTitle>
            <FieldDescription className="text-xs">
              Reclaim exported dataset copies and intermediate checkpoints from completed runs.
              Final LoRA weights are always preserved.
            </FieldDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || !canClean}
            onClick={() => setConfirmOpen(true)}
          >
            {busy && <Spinner className="size-3.5" />}
            {canClean ? `Clean (${formatFileSize(selectedBytes)})` : "Clean Artifacts"}
          </Button>
        </div>

        {totalBytes === 0 ? (
          <p className="mt-2 rounded-lg border bg-muted/15 px-3 py-2.5 text-xs text-muted-foreground">
            No cleanable exports or intermediate checkpoints found in completed runs.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            <div className="divide-y rounded-lg border bg-muted/15">
              <label className="flex items-start justify-between gap-3 px-3 py-2.5 text-xs">
                <div className="flex items-start gap-2.5">
                  <Checkbox
                    checked={includeExports && exportBytes > 0}
                    disabled={busy || exportBytes <= 0}
                    onCheckedChange={(v) => setIncludeExports(v === true)}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-foreground">
                      Temporary Dataset Exports ({summary.reclaimable_job_exports_count} runs)
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Removes <code>jobs/&lt;id&gt;/dataset/</code> snapshots. Original project
                      images stay untouched.
                    </p>
                  </div>
                </div>
                <span className="shrink-0 font-medium tabular-nums">
                  {formatFileSize(exportBytes)}
                </span>
              </label>

              <label className="flex items-start justify-between gap-3 px-3 py-2.5 text-xs">
                <div className="flex items-start gap-2.5">
                  <Checkbox
                    checked={includeIntermediate && intermediateBytes > 0}
                    disabled={busy || intermediateBytes <= 0}
                    onCheckedChange={(v) => setIncludeIntermediate(v === true)}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-foreground">
                      Intermediate Checkpoints ({summary.reclaimable_intermediate_checkpoints_count}{" "}
                      files)
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Deletes earlier step snapshots while keeping each run&apos;s final{" "}
                      <code>.safetensors</code> output.
                    </p>
                  </div>
                </div>
                <span className="shrink-0 font-medium tabular-nums">
                  {formatFileSize(intermediateBytes)}
                </span>
              </label>
            </div>

            {jobs.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => !prev)}
                  className="flex cursor-pointer items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                >
                  {expanded ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                  {expanded ? "Hide" : "Show"} {jobs.length} affected run
                  {jobs.length === 1 ? "" : "s"}
                </button>
                {expanded && (
                  <div className="mt-1.5 max-h-40 divide-y overflow-y-auto rounded-lg border bg-background/60">
                    {jobs.map((job) => (
                      <div
                        key={job.job_id}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <span className="truncate font-medium text-foreground">
                            {job.job_name}
                          </span>
                          <span className="ml-1.5 text-muted-foreground">({job.dataset_name})</span>
                        </div>
                        <span className="shrink-0 text-muted-foreground tabular-nums">
                          {job.export_bytes > 0 && `export ${formatFileSize(job.export_bytes)}`}
                          {job.export_bytes > 0 && job.intermediate_checkpoint_bytes > 0 && " · "}
                          {job.intermediate_checkpoint_bytes > 0 &&
                            `${job.intermediate_checkpoint_count} ckpt (${formatFileSize(job.intermediate_checkpoint_bytes)})`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Field>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clean completed run artifacts?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove {formatFileSize(selectedBytes)} of{" "}
              {includeExports && includeIntermediate
                ? "exported dataset copies and intermediate checkpoints"
                : includeExports
                  ? "exported dataset copies"
                  : "intermediate checkpoints"}{" "}
              from completed runs. Final LoRA weights and original project datasets will not be
              touched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirm()}>
              Clean {formatFileSize(selectedBytes)}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
