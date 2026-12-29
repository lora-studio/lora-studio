import { ArrowLeft, Clock, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ModalityBadge } from "@/components/ModalityBadge";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useRetainedValue } from "@/hooks/useRetainedValue";
import type { TrashedDatasetSummary, TrashListResponse } from "@/lib/api";
import { formatFileSize, formatRelativeDate } from "@/lib/format";

interface ProjectTrashViewProps {
  trash: TrashListResponse | null;
  onBack: () => void;
  onRefresh: () => void;
  onRestore: (datasetId: string, name: string) => Promise<void>;
  onDeleteForever: (datasetId: string, name: string) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
}

function formatExpiryLabel(item: TrashedDatasetSummary): string {
  if (item.days_remaining === null || item.days_remaining === undefined) {
    return "Never expires";
  }
  if (item.days_remaining <= 0) {
    return "Expires today";
  }
  return item.days_remaining === 1 ? "Expires in 1 day" : `Expires in ${item.days_remaining} days`;
}

export function ProjectTrashView({
  trash,
  onBack,
  onRefresh,
  onRestore,
  onDeleteForever,
  onEmptyTrash,
}: ProjectTrashViewProps) {
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [emptying, setEmptying] = useState(false);
  const [confirmEmptyOpen, setConfirmEmptyOpen] = useState(false);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<TrashedDatasetSummary | null>(
    null,
  );
  const displayDeleteTarget = useRetainedValue(confirmDeleteTarget);
  const busyIdsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const items = trash?.items ?? [];
  const totalCount = trash?.total_count ?? items.length;
  const totalSize = trash?.total_size_bytes ?? 0;
  const retentionDays = trash?.retention_days ?? 30;

  const handleRestore = async (item: TrashedDatasetSummary) => {
    if (busyIdsRef.current.has(item.id)) return;
    busyIdsRef.current.add(item.id);
    setBusyIds((prev) => new Set(prev).add(item.id));
    try {
      await onRestore(item.id, item.name);
    } finally {
      busyIdsRef.current.delete(item.id);
      if (mountedRef.current) {
        setBusyIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
      }
    }
  };

  const handleConfirmDeleteForever = async () => {
    if (!confirmDeleteTarget) return;
    const target = confirmDeleteTarget;
    if (busyIdsRef.current.has(target.id)) return;
    setConfirmDeleteTarget(null);
    busyIdsRef.current.add(target.id);
    setBusyIds((prev) => new Set(prev).add(target.id));
    try {
      await onDeleteForever(target.id, target.name);
    } finally {
      busyIdsRef.current.delete(target.id);
      if (mountedRef.current) {
        setBusyIds((prev) => {
          const next = new Set(prev);
          next.delete(target.id);
          return next;
        });
      }
    }
  };

  const handleConfirmEmpty = async () => {
    setConfirmEmptyOpen(false);
    setEmptying(true);
    try {
      await onEmptyTrash();
    } finally {
      setEmptying(false);
    }
  };

  return (
    <>
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Back to projects"
                  onClick={onBack}
                >
                  <ArrowLeft className="size-4" />
                </Button>
                <h1 className="text-lg font-semibold tracking-tight">Trash</h1>
                <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                  {totalCount}
                </Badge>
                {totalSize > 0 && (
                  <Badge variant="outline" className="h-5 px-1.5 text-[11px] tabular-nums">
                    {formatFileSize(totalSize)} recoverable
                  </Badge>
                )}
              </div>
              <p className="pl-10 text-xs text-muted-foreground">
                {retentionDays > 0
                  ? `Items in Trash are automatically removed after ${retentionDays} days.`
                  : "Automatic cleanup is off. Items stay in Trash until deleted manually."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      aria-label="Refresh trash"
                      onClick={onRefresh}
                    />
                  }
                >
                  <RefreshCw className="size-3.5" />
                </TooltipTrigger>
                <TooltipContent>Refresh Trash</TooltipContent>
              </Tooltip>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={totalCount === 0 || emptying}
                onClick={() => setConfirmEmptyOpen(true)}
              >
                {emptying ? <Spinner className="size-3.5" /> : <Trash2 className="size-3.5" />}
                Empty Trash
              </Button>
            </div>
          </div>

          {items.length === 0 ? (
            <Empty className="rounded-xl border border-dashed border-border/70 p-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Trash2 />
                </EmptyMedia>
                <EmptyTitle className="text-sm">Trash is empty</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Deleted projects appear here so you can restore them or free disk space
                  permanently.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button type="button" size="sm" variant="outline" onClick={onBack}>
                  <ArrowLeft className="size-3.5" />
                  Back to Projects
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => {
                const isBusy = busyIds.has(item.id);
                const deletedLabel = formatRelativeDate(item.deleted_at);
                const runCount = item.run_count ?? 0;
                const itemUnit = item.modality === "video" ? "clips" : "images";

                return (
                  <Card key={item.id} size="sm" className="flex flex-col justify-between gap-3">
                    <CardHeader className="space-y-2 pb-1">
                      <div className="flex items-center justify-between gap-2">
                        <ModalityBadge modality={item.modality} />
                        <Badge
                          variant="outline"
                          className="h-5 gap-1 px-1.5 text-[10px] tabular-nums text-muted-foreground"
                        >
                          <Clock className="size-3" aria-hidden="true" />
                          {formatExpiryLabel(item)}
                        </Badge>
                      </div>
                      <div className="space-y-0.5">
                        <CardTitle className="truncate text-sm">{item.name}</CardTitle>
                        <CardDescription className="line-clamp-1 text-xs">
                          {item.description || `${item.target_resolution}px target`}
                        </CardDescription>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-3 pt-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-muted-foreground">
                        <span>
                          {item.item_count} {itemUnit} · {runCount} runs
                        </span>
                        <span className="font-medium text-foreground">
                          {formatFileSize(item.size_bytes)}
                        </span>
                      </div>

                      {deletedLabel && (
                        <div
                          className="text-[10px] text-muted-foreground/80"
                          title={item.deleted_at}
                        >
                          Moved to Trash {deletedLabel}
                        </div>
                      )}

                      <div className="flex items-center gap-2 border-t border-border/50 pt-2.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="flex-1"
                          disabled={isBusy || emptying}
                          onClick={() => void handleRestore(item)}
                        >
                          {isBusy ? (
                            <Spinner className="size-3" />
                          ) : (
                            <RotateCcw className="size-3" />
                          )}
                          Restore
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="destructive"
                          disabled={isBusy || emptying}
                          onClick={() => setConfirmDeleteTarget(item)}
                        >
                          <Trash2 className="size-3" />
                          Delete Forever
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </ScrollArea>

      <AlertDialog open={confirmEmptyOpen} onOpenChange={setConfirmEmptyOpen}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Empty Trash?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete {totalCount} {totalCount === 1 ? "project" : "projects"}{" "}
              and free {formatFileSize(totalSize)} of managed files. External folders on disk will
              not be touched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              size="sm"
              onClick={() => void handleConfirmEmpty()}
            >
              Empty Trash
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(confirmDeleteTarget)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteTarget(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete project forever?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{displayDeleteTarget?.name}&rdquo; and its managed uploads, thumbnails, and
              training artifacts ({formatFileSize(displayDeleteTarget?.size_bytes ?? 0)}) will be
              permanently removed. External folders on disk will not be touched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              size="sm"
              onClick={() => void handleConfirmDeleteForever()}
            >
              Delete Forever
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
