import { AlertCircle, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { FieldGroup, FieldSeparator } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { StorageCleanupSkeleton } from "@/features/settings/SettingsSkeletons";
import { DiskSpaceBadge } from "@/features/settings/models-storage/DiskSpaceBadge";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import { formatFileSize } from "@/lib/format";
import { CachedModelsCleanupCard } from "./CachedModelsCleanupCard";
import { JobArtifactsCleanCard } from "./JobArtifactsCleanCard";
import { QuickCleanCard } from "./QuickCleanCard";
import { useStorageOverview } from "./useStorageOverview";

interface StorageCleanupSectionProps {
  backendReady: boolean;
  storageOverview: ReturnType<typeof useStorageOverview>;
}

export function StorageCleanupSection({
  backendReady,
  storageOverview,
}: StorageCleanupSectionProps) {
  const {
    overview,
    loading,
    refreshing,
    error,
    busyAction,
    refresh,
    cleanCaches,
    cleanJobArtifacts,
    deleteModels,
    emptyTrash,
  } = storageOverview;
  const [confirmTrashOpen, setConfirmTrashOpen] = useState(false);
  const showSkeleton = useDelayedPending(loading && !overview);

  if (!backendReady) {
    return (
      <Alert>
        <AlertCircle className="size-3.5" />
        <AlertDescription className="text-xs">
          Storage cleanup becomes available once the local backend is connected.
        </AlertDescription>
      </Alert>
    );
  }

  if (loading && !overview) {
    return showSkeleton ? <StorageCleanupSkeleton /> : null;
  }

  if (!overview) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="size-3.5" />
        <AlertDescription className="flex items-center justify-between gap-2 text-xs">
          <span>{error ?? "Failed to inspect storage usage."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void refresh()}>
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const { summary } = overview;

  return (
    <>
      <FieldGroup>
        {/* Drives overview + Refresh */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">Disks &amp; Breakdown</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              disabled={refreshing || busyAction !== null}
              onClick={() => void refresh()}
            >
              {refreshing ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" />}
              Refresh
            </Button>
          </div>
          {(() => {
            const drives = overview.drives ?? [];
            return drives.map((drive, idx) => (
              <DiskSpaceBadge
                key={drive.probe_path}
                disk={drive}
                label={
                  drives.length === 1 ? "Storage drive" : idx === 0 ? "Data drive" : "Models drive"
                }
                loading={refreshing}
              />
            ));
          })()}
        </div>

        {/* Summary KPI tiles */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-lg border bg-muted/20 px-3 py-2.5">
            <div className="text-[11px] leading-tight text-muted-foreground">Models Cache</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums">
              {formatFileSize(summary.models_cache_bytes)}
            </div>
            <div className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
              {summary.models_count} {summary.models_count === 1 ? "repo" : "repos"}
            </div>
          </div>

          <div className="rounded-lg border bg-muted/20 px-3 py-2.5">
            <div className="text-[11px] leading-tight text-muted-foreground">Active Projects</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums">
              {formatFileSize(summary.projects_active_bytes)}
            </div>
            <div className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
              {summary.projects_active_count}{" "}
              {summary.projects_active_count === 1 ? "project" : "projects"}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-[11px] leading-tight text-muted-foreground">Project Trash</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums">
                {formatFileSize(summary.projects_trash_bytes)}
              </div>
              <div className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
                {summary.projects_trash_count} trashed
              </div>
            </div>
            {summary.projects_trash_count > 0 && (
              <Button
                type="button"
                variant="destructive"
                size="xs"
                disabled={busyAction !== null}
                onClick={() => setConfirmTrashOpen(true)}
                className="shrink-0"
              >
                <Trash2 />
                Empty
              </Button>
            )}
          </div>

          <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5">
            <div className="text-[11px] leading-tight text-muted-foreground">Quick Reclaimable</div>
            <div className="mt-0.5 text-sm font-semibold text-primary tabular-nums">
              {formatFileSize(summary.total_reclaimable_bytes)}
            </div>
            <div className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
              Caches, runs &amp; trash
            </div>
          </div>
        </div>

        <FieldSeparator />

        <QuickCleanCard
          items={overview.cleanable_caches ?? []}
          busy={busyAction !== null}
          onClean={cleanCaches}
        />

        <FieldSeparator />

        <JobArtifactsCleanCard
          jobs={overview.cleanable_jobs ?? []}
          summary={summary}
          busy={busyAction !== null}
          onClean={cleanJobArtifacts}
        />

        <FieldSeparator />

        <CachedModelsCleanupCard
          models={overview.cached_models ?? []}
          hfHome={overview.effective_hf_home}
          busy={busyAction !== null}
          onDelete={deleteModels}
        />
      </FieldGroup>

      <AlertDialog open={confirmTrashOpen} onOpenChange={setConfirmTrashOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Empty Project Trash?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes {summary.projects_trash_count} trashed project
              {summary.projects_trash_count === 1 ? "" : "s"} (
              {formatFileSize(summary.projects_trash_bytes)}). External source folders are never
              touched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmTrashOpen(false);
                void emptyTrash();
              }}
            >
              Empty Trash
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
