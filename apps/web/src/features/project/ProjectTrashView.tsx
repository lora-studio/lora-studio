import { ArrowLeft, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { ProjectSelectionBar } from "@/features/project/ProjectSelectionBar";
import { TrashedProjectCard } from "@/features/project/TrashedProjectCard";
import { useCardGridSelection } from "@/features/project/useCardGridSelection";
import { useCardMarqueeSelection } from "@/features/project/useCardMarqueeSelection";
import { useRetainedValue } from "@/hooks/useRetainedValue";
import type { TrashedDatasetSummary, TrashListResponse } from "@/lib/api";
import { formatFileSize } from "@/lib/format";

interface ProjectTrashViewProps {
  trash: TrashListResponse | null;
  onBack: () => void;
  onRefresh: () => void;
  onRestore: (datasetId: string, name: string) => Promise<void>;
  onDeleteForever: (datasetId: string, name: string) => Promise<void>;
  onBatchRestore: (datasetIds: string[]) => Promise<void>;
  onBatchDeleteForever: (datasetIds: string[]) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
}

export function ProjectTrashView({
  trash,
  onBack,
  onRefresh,
  onRestore,
  onDeleteForever,
  onBatchRestore,
  onBatchDeleteForever,
  onEmptyTrash,
}: ProjectTrashViewProps) {
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [emptying, setEmptying] = useState(false);
  const [confirmEmptyOpen, setConfirmEmptyOpen] = useState(false);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<TrashedDatasetSummary | null>(
    null,
  );
  const [confirmBatchDeleteIds, setConfirmBatchDeleteIds] = useState<string[] | null>(null);
  const displayDeleteTarget = useRetainedValue(confirmDeleteTarget);
  const displayBatchDeleteIds = useRetainedValue(
    confirmBatchDeleteIds && confirmBatchDeleteIds.length > 0 ? confirmBatchDeleteIds : null,
  );
  const busyIdsRef = useRef<Set<string>>(new Set());
  const contentRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const items = useMemo(() => trash?.items ?? [], [trash?.items]);
  const orderedIds = useMemo(() => items.map((item) => item.id), [items]);
  const totalCount = trash?.total_count ?? items.length;
  const totalSize = trash?.total_size_bytes ?? 0;
  const retentionDays = trash?.retention_days ?? 30;
  const hasBlockingModal =
    confirmEmptyOpen || Boolean(confirmDeleteTarget) || Boolean(confirmBatchDeleteIds);

  const selection = useCardGridSelection({
    orderedIds,
    enabled: items.length > 0,
    hasBlockingModal,
  });

  const { marqueeRect, onCanvasPointerDown } = useCardMarqueeSelection({
    contentRef,
    selectedIds: selection.selectedIds,
    onSetSelection: selection.setSelection,
    onClearSelection: selection.clearSelection,
    enabled: items.length > 0 && !hasBlockingModal,
  });

  const selectedItems = useMemo(
    () => items.filter((item) => selection.selectedIds.has(item.id)),
    [items, selection.selectedIds],
  );
  const selectedSizeBytes = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.size_bytes, 0),
    [selectedItems],
  );
  const displayBatchSizeBytes = useMemo(() => {
    if (!displayBatchDeleteIds) return 0;
    const idSet = new Set(displayBatchDeleteIds);
    return items
      .filter((item) => idSet.has(item.id))
      .reduce((sum, item) => sum + item.size_bytes, 0);
  }, [displayBatchDeleteIds, items]);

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

  const handleBatchRestoreClick = async () => {
    const ids = Array.from(selection.selectedIds);
    if (ids.length === 0 || bulkBusy || emptying) return;
    setBulkBusy(true);
    try {
      await onBatchRestore(ids);
      selection.clearSelection();
    } finally {
      if (mountedRef.current) setBulkBusy(false);
    }
  };

  const handleConfirmBatchDelete = async () => {
    if (!confirmBatchDeleteIds || confirmBatchDeleteIds.length === 0) return;
    const ids = confirmBatchDeleteIds;
    setConfirmBatchDeleteIds(null);
    setBulkBusy(true);
    try {
      await onBatchDeleteForever(ids);
      selection.clearSelection();
    } finally {
      if (mountedRef.current) setBulkBusy(false);
    }
  };

  const handleConfirmEmpty = async () => {
    setConfirmEmptyOpen(false);
    setEmptying(true);
    try {
      await onEmptyTrash();
      selection.clearSelection();
    } finally {
      if (mountedRef.current) setEmptying(false);
    }
  };

  const selectedCount = selection.selectedIds.size;
  const anyBulkDisabled = bulkBusy || emptying;

  return (
    <>
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <ScrollArea className="min-h-0 flex-1">
          <div
            ref={contentRef}
            onPointerDown={onCanvasPointerDown}
            className="relative mx-auto flex min-h-full w-full max-w-6xl flex-col gap-6 px-6 pt-6 pb-20 sm:px-8 sm:pt-7"
          >
            {marqueeRect && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute z-30 rounded border border-primary bg-primary/15"
                style={{
                  left: marqueeRect.left,
                  top: marqueeRect.top,
                  width: marqueeRect.width,
                  height: marqueeRect.height,
                }}
              />
            )}

            <div
              data-marquee-ignore="true"
              className="flex flex-col gap-3 border-b border-border/60 pb-5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="mt-0.5 shrink-0"
                  aria-label="Back to projects"
                  onClick={onBack}
                >
                  <ArrowLeft className="size-4" />
                </Button>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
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
                  <p className="text-xs text-muted-foreground">
                    {retentionDays > 0
                      ? `Items in Trash are automatically removed after ${retentionDays} days.`
                      : "Automatic cleanup is off. Items stay in Trash until deleted manually."}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        size="icon"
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
                  size="default"
                  variant="destructive"
                  className="text-xs"
                  disabled={totalCount === 0 || anyBulkDisabled}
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
                  const isSelected = selection.selectedIds.has(item.id);
                  return (
                    <TrashedProjectCard
                      key={item.id}
                      item={item}
                      isBusy={busyIds.has(item.id)}
                      disabled={anyBulkDisabled}
                      isSelected={isSelected}
                      hasAnySelection={selectedCount > 0}
                      isMultiSelected={isSelected && selectedCount > 1}
                      selectedCount={selectedCount}
                      onSelect={selection.handleSelect}
                      onRestore={(target) => void handleRestore(target)}
                      onDeleteForever={(target) => setConfirmDeleteTarget(target)}
                      onBatchRestore={() => void handleBatchRestoreClick()}
                      onBatchDeleteForever={() =>
                        setConfirmBatchDeleteIds(Array.from(selection.selectedIds))
                      }
                    />
                  );
                })}
              </div>
            )}
          </div>
        </ScrollArea>

        <ProjectSelectionBar
          selectedCount={selectedCount}
          totalCount={items.length}
          allSelected={items.length > 0 && selectedCount === items.length}
          meta={
            selectedSizeBytes > 0 ? (
              <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
                {formatFileSize(selectedSizeBytes)}
              </Badge>
            ) : null
          }
          onSelectAll={selection.selectAll}
          onClear={selection.clearSelection}
          actions={
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="text-xs"
                disabled={anyBulkDisabled}
                onClick={() => void handleBatchRestoreClick()}
              >
                {bulkBusy ? <Spinner className="size-3.5" /> : <RotateCcw className="size-3.5" />}
                Restore ({selectedCount})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="text-xs"
                disabled={anyBulkDisabled}
                onClick={() => setConfirmBatchDeleteIds(Array.from(selection.selectedIds))}
              >
                <Trash2 className="size-3.5" />
                Delete Forever ({selectedCount})
              </Button>
            </>
          }
        />
      </div>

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

      <AlertDialog
        open={Boolean(confirmBatchDeleteIds && confirmBatchDeleteIds.length > 0)}
        onOpenChange={(open) => {
          if (!open) setConfirmBatchDeleteIds(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {displayBatchDeleteIds?.length ?? 0} projects forever?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete {displayBatchDeleteIds?.length ?? 0} selected projects
              and free {formatFileSize(displayBatchSizeBytes)} of managed files. External folders on
              disk will not be touched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              size="sm"
              onClick={() => void handleConfirmBatchDelete()}
            >
              Delete Forever
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
