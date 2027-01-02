import {
  ChevronDown,
  FileArchive,
  FolderKanban,
  FolderOpen,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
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
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { ProjectsGridSkeleton } from "@/features/dataset/studio/DatasetSkeletons";
import { ProjectCard } from "@/features/project/ProjectCard";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import {
  countProjectsByModality,
  countProjectsByStatus,
  filterAndPartitionProjects,
  type ModalityFilter,
  resolveAvailableModalities,
  type SortOption,
  type StatusFilter,
} from "@/features/project/projectFilterHelpers";
import { ProjectsFilterBar } from "@/features/project/ProjectsFilterBar";
import { ProjectSelectionBar } from "@/features/project/ProjectSelectionBar";
import type { ProjectStep } from "@/features/project/ProjectStepper";
import { ProjectTrashView } from "@/features/project/ProjectTrashView";
import { useCardGridSelection } from "@/features/project/useCardGridSelection";
import { useCardMarqueeSelection } from "@/features/project/useCardMarqueeSelection";
import { useRetainedValue } from "@/hooks/useRetainedValue";
import type { DatasetSummary, TrashListResponse } from "@/lib/api";
import { readStoredString, UI_STORAGE_KEYS, writeStoredString } from "@/lib/app/ui-state";
import { guardBackgroundContextMenu } from "@/lib/app/text-context-menu";

interface DatasetPickerViewProps {
  datasets: DatasetSummary[];
  trash: TrashListResponse | null;
  loading?: boolean;
  importing: boolean;
  pinningIds: ReadonlySet<string>;
  onTogglePinDataset: (ds: DatasetSummary) => void;
  onOpenProject: (datasetId: string, step: ProjectStep) => void;
  onEditDataset: (ds: DatasetSummary) => void;
  onDeleteDataset: (ds: DatasetSummary) => void;
  onOpenExportArchive: (datasetId: string) => void;
  onRefreshDatasets: () => void;
  onRefreshTrash: () => void;
  onRestoreDataset: (datasetId: string, name: string) => Promise<void>;
  onPermanentDeleteDataset: (datasetId: string, name: string) => Promise<void>;
  onBatchPinDatasets: (datasetIds: string[], pinned: boolean) => Promise<void>;
  onBatchDeleteDatasets: (datasetIds: string[]) => Promise<void>;
  onBatchRestoreDatasets: (datasetIds: string[]) => Promise<void>;
  onBatchPermanentDeleteDatasets: (datasetIds: string[]) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
  onCreateDataset: () => void;
  onImportCollectionArchive: () => void;
  onImportCollectionFolder: () => void;
}

export function DatasetPickerView({
  datasets,
  trash,
  loading = false,
  importing,
  pinningIds,
  onTogglePinDataset,
  onOpenProject,
  onEditDataset,
  onDeleteDataset,
  onOpenExportArchive,
  onRefreshDatasets,
  onRefreshTrash,
  onRestoreDataset,
  onPermanentDeleteDataset,
  onBatchPinDatasets,
  onBatchDeleteDatasets,
  onBatchRestoreDatasets,
  onBatchPermanentDeleteDatasets,
  onEmptyTrash,
  onCreateDataset,
  onImportCollectionArchive,
  onImportCollectionFolder,
}: DatasetPickerViewProps) {
  const [viewTrash, setViewTrash] = useState(false);
  const [search, setSearch] = useState("");
  const [modalityFilter, setModalityFilter] = useState<ModalityFilter>(
    () => readStoredString(UI_STORAGE_KEYS.projectsModalityFilter) ?? "all",
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("updated");
  const [confirmBatchDeleteIds, setConfirmBatchDeleteIds] = useState<string[] | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const displayBatchDeleteIds = useRetainedValue(
    confirmBatchDeleteIds && confirmBatchDeleteIds.length > 0 ? confirmBatchDeleteIds : null,
  );

  useEffect(() => {
    writeStoredString(
      UI_STORAGE_KEYS.projectsModalityFilter,
      modalityFilter === "all" ? null : modalityFilter,
    );
  }, [modalityFilter]);

  const availableModalities = useMemo(() => resolveAvailableModalities(datasets), [datasets]);

  const effectiveModalityFilter: ModalityFilter =
    modalityFilter === "all" || availableModalities.includes(modalityFilter)
      ? modalityFilter
      : "all";

  const modalityCounts = useMemo(
    () => countProjectsByModality(datasets, availableModalities),
    [datasets, availableModalities],
  );

  const statusCounts = useMemo(
    () => countProjectsByStatus(datasets, effectiveModalityFilter),
    [datasets, effectiveModalityFilter],
  );

  const filtered = useMemo(
    () =>
      filterAndPartitionProjects(datasets, {
        search,
        modalityFilter: effectiveModalityFilter,
        statusFilter,
        sortBy,
      }),
    [datasets, search, effectiveModalityFilter, statusFilter, sortBy],
  );

  const hasActiveFilters =
    search.trim().length > 0 || effectiveModalityFilter !== "all" || statusFilter !== "all";
  const resetFilters = () => {
    setSearch("");
    setModalityFilter("all");
    setStatusFilter("all");
  };

  const trashCount = trash?.total_count ?? 0;
  const trashEnabled = trash?.trash_enabled ?? true;
  const trashRetentionDays = trash?.retention_days ?? 30;
  const showTrashButton = trashCount > 0 || trashEnabled;

  const orderedVisibleIds = useMemo(
    () => [...filtered.pinned, ...filtered.unpinned].map((ds) => ds.id),
    [filtered.pinned, filtered.unpinned],
  );

  const selection = useCardGridSelection({
    orderedIds: orderedVisibleIds,
    enabled: !viewTrash && !loading && datasets.length > 0,
    hasBlockingModal: Boolean(confirmBatchDeleteIds),
  });

  const { marqueeRect, onCanvasPointerDown } = useCardMarqueeSelection({
    contentRef,
    selectedIds: selection.selectedIds,
    onSetSelection: selection.setSelection,
    onClearSelection: selection.clearSelection,
    enabled: !viewTrash && !loading && orderedVisibleIds.length > 0 && !confirmBatchDeleteIds,
  });

  const selectedProjects = useMemo(
    () => datasets.filter((ds) => selection.selectedIds.has(ds.id)),
    [datasets, selection.selectedIds],
  );
  const allSelectedPinned =
    selectedProjects.length > 0 && selectedProjects.every((ds) => Boolean(ds.pinned));
  const selectedCount = selection.selectedIds.size;

  const handleBatchTogglePin = async (pinned: boolean) => {
    const ids = Array.from(selection.selectedIds);
    if (ids.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      await onBatchPinDatasets(ids, pinned);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleConfirmBatchDelete = async () => {
    if (!confirmBatchDeleteIds || confirmBatchDeleteIds.length === 0) return;
    const ids = confirmBatchDeleteIds;
    setConfirmBatchDeleteIds(null);
    setBulkBusy(true);
    try {
      await onBatchDeleteDatasets(ids);
      selection.clearSelection();
    } finally {
      setBulkBusy(false);
    }
  };

  const batchDeletePreviewNames = useMemo(() => {
    if (!displayBatchDeleteIds) return "";
    const idSet = new Set(displayBatchDeleteIds);
    const names = datasets.filter((ds) => idSet.has(ds.id)).map((ds) => ds.name);
    if (names.length <= 3) return names.join(", ");
    return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
  }, [datasets, displayBatchDeleteIds]);

  const renderCard = (ds: DatasetSummary) => {
    const isSelected = selection.selectedIds.has(ds.id);
    return (
      <ProjectCard
        key={ds.id}
        project={ds}
        onOpenProject={onOpenProject}
        onEditProject={onEditDataset}
        onDeleteProject={onDeleteDataset}
        onOpenExportArchive={onOpenExportArchive}
        onTogglePin={onTogglePinDataset}
        isPinPending={pinningIds.has(ds.id)}
        trashEnabled={trashEnabled}
        isSelected={isSelected}
        hasAnySelection={selectedCount > 0}
        isMultiSelected={isSelected && selectedCount > 1}
        selectedCount={selectedCount}
        allSelectedPinned={allSelectedPinned}
        onSelect={selection.handleSelect}
        onBatchTogglePin={(pinned) => void handleBatchTogglePin(pinned)}
        onBatchDelete={() => setConfirmBatchDeleteIds(Array.from(selection.selectedIds))}
      />
    );
  };

  const contextMenuItems = (
    <ContextMenuContent className="w-52">
      <ContextMenuItem onClick={onCreateDataset}>
        <Plus />
        New Project...
      </ContextMenuItem>
      <ContextMenuItem disabled={importing} onClick={onImportCollectionArchive}>
        <FileArchive />
        Import Collection Archive...
      </ContextMenuItem>
      <ContextMenuItem disabled={importing} onClick={onImportCollectionFolder}>
        <FolderOpen />
        Import Local Folder...
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onClick={onRefreshDatasets}>
        <RefreshCw />
        Refresh Projects
      </ContextMenuItem>
    </ContextMenuContent>
  );

  const showLoadingSkeleton = useDelayedPending(loading && datasets.length === 0);

  if (viewTrash) {
    return (
      <ProjectTrashView
        trash={trash}
        onBack={() => setViewTrash(false)}
        onRefresh={onRefreshTrash}
        onRestore={onRestoreDataset}
        onDeleteForever={onPermanentDeleteDataset}
        onBatchRestore={onBatchRestoreDatasets}
        onBatchDeleteForever={onBatchPermanentDeleteDatasets}
        onEmptyTrash={onEmptyTrash}
      />
    );
  }

  if (loading && datasets.length === 0) {
    return showLoadingSkeleton ? <ProjectsGridSkeleton /> : <div className="flex-1" />;
  }

  if (datasets.length === 0) {
    return (
      <ContextMenu>
        <ContextMenuTrigger
          onContextMenuCapture={guardBackgroundContextMenu}
          className="flex min-h-0 flex-1 flex-col"
        >
          <Empty className="flex-1 p-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FolderKanban />
              </EmptyMedia>
              <EmptyTitle className="text-lg">Welcome to LoRA Studio</EmptyTitle>
              <EmptyDescription>
                Create your first LoRA project to curate datasets, prepare captions, train weights,
                and export checkpoints in one guided workspace.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button onClick={onCreateDataset}>
                  <Plus className="size-4" />
                  New Project
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="outline" disabled={importing} />}>
                    {importing ? <Spinner className="size-4" /> : <Upload className="size-4" />}
                    Import Collection
                    <ChevronDown className="size-3.5 opacity-60" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="center" sideOffset={6} className="w-56">
                    <DropdownMenuItem onClick={onImportCollectionArchive}>
                      <FileArchive
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      Archive (.zip / .tar.gz)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={onImportCollectionFolder}>
                      <FolderOpen
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      Local Folder
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Or drag &amp; drop a LoRA Studio export{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/85">
                  .zip
                </code>{" "}
                or photo folder directly here.
              </p>
              {trashCount > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="mt-2 gap-1.5 text-xs text-muted-foreground"
                  onClick={() => setViewTrash(true)}
                >
                  <Trash2 className="size-3.5" />
                  View Trash ({trashCount})
                </Button>
              )}
            </EmptyContent>
          </Empty>
        </ContextMenuTrigger>
        {contextMenuItems}
      </ContextMenu>
    );
  }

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
              className="flex flex-col gap-3 border-b border-border/60 pb-5 select-none sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <h1 className="text-lg font-semibold tracking-tight">Projects</h1>
                  <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                    {hasActiveFilters
                      ? `${filtered.all.length} of ${datasets.length}`
                      : datasets.length}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Select a LoRA project to curate data, prepare captions, train, and export.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        aria-label="Refresh projects"
                        onClick={onRefreshDatasets}
                      />
                    }
                  >
                    <RefreshCw className="size-3.5" />
                  </TooltipTrigger>
                  <TooltipContent>Refresh projects</TooltipContent>
                </Tooltip>
                {showTrashButton && (
                  <Button
                    type="button"
                    size="default"
                    variant="outline"
                    className="gap-1.5 text-xs"
                    onClick={() => setViewTrash(true)}
                  >
                    <Trash2 className="size-3.5" />
                    <span>Trash</span>
                    {trashCount > 0 && (
                      <Badge variant="secondary" className="h-4.5 px-1.5 text-[10px] tabular-nums">
                        {trashCount}
                      </Badge>
                    )}
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        size="default"
                        variant="outline"
                        className="text-xs"
                        disabled={importing}
                      />
                    }
                  >
                    {importing ? <Spinner className="size-3.5" /> : <Upload className="size-3.5" />}
                    Import Collection
                    <ChevronDown className="size-3.5 opacity-60" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={6} className="w-56">
                    <DropdownMenuItem onClick={onImportCollectionArchive}>
                      <FileArchive
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      Archive (.zip / .tar.gz)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={onImportCollectionFolder}>
                      <FolderOpen
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      Local Folder
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button size="default" className="text-xs" onClick={onCreateDataset}>
                  <Plus className="size-3.5" />
                  New Project
                </Button>
              </div>
            </div>

            <div data-marquee-ignore="true">
              <ProjectsFilterBar
                search={search}
                onSearchChange={setSearch}
                availableModalities={availableModalities}
                modalityFilter={effectiveModalityFilter}
                modalityCounts={modalityCounts}
                onModalityFilterChange={setModalityFilter}
                statusFilter={statusFilter}
                statusCounts={statusCounts}
                onStatusFilterChange={setStatusFilter}
                sortBy={sortBy}
                onSortByChange={setSortBy}
                hasActiveFilters={hasActiveFilters}
                onResetFilters={resetFilters}
              />
            </div>

            <ContextMenu>
              <ContextMenuTrigger
                onContextMenuCapture={guardBackgroundContextMenu}
                className="flex flex-1 flex-col"
              >
                {filtered.all.length === 0 ? (
                  <Empty className="rounded-xl border border-dashed border-border/70 p-10">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Search />
                      </EmptyMedia>
                      <EmptyTitle className="text-sm">No matching projects</EmptyTitle>
                      <EmptyDescription className="text-xs">
                        Try adjusting your search query, project type, or status filter.
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button type="button" size="sm" variant="outline" onClick={resetFilters}>
                        Reset filters
                      </Button>
                    </EmptyContent>
                  </Empty>
                ) : filtered.pinned.length > 0 ? (
                  <div className="flex flex-col gap-7">
                    <section aria-labelledby="pinned-projects-heading" className="space-y-3.5">
                      <h2
                        id="pinned-projects-heading"
                        className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                      >
                        <Pin className="size-3.5 text-primary" aria-hidden="true" />
                        <span>Pinned</span>
                        <Badge
                          variant="secondary"
                          className="h-4.5 px-1.5 text-[10px] tabular-nums"
                        >
                          {filtered.pinned.length}
                        </Badge>
                      </h2>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {filtered.pinned.map(renderCard)}
                      </div>
                    </section>

                    {filtered.unpinned.length > 0 && (
                      <section aria-labelledby="other-projects-heading" className="space-y-3.5">
                        <h2
                          id="other-projects-heading"
                          className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                        >
                          <span>All projects</span>
                          <Badge
                            variant="secondary"
                            className="h-4.5 px-1.5 text-[10px] tabular-nums"
                          >
                            {filtered.unpinned.length}
                          </Badge>
                        </h2>
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                          {filtered.unpinned.map(renderCard)}
                        </div>
                      </section>
                    )}
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {filtered.unpinned.map(renderCard)}
                  </div>
                )}
              </ContextMenuTrigger>
              {contextMenuItems}
            </ContextMenu>
          </div>
        </ScrollArea>

        <ProjectSelectionBar
          selectedCount={selectedCount}
          totalCount={orderedVisibleIds.length}
          allSelected={orderedVisibleIds.length > 0 && selectedCount === orderedVisibleIds.length}
          onSelectAll={selection.selectAll}
          onClear={selection.clearSelection}
          actions={
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="text-xs"
                disabled={bulkBusy}
                onClick={() => void handleBatchTogglePin(!allSelectedPinned)}
              >
                {allSelectedPinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                {allSelectedPinned ? `Unpin (${selectedCount})` : `Pin (${selectedCount})`}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="text-xs"
                disabled={bulkBusy}
                onClick={() => setConfirmBatchDeleteIds(Array.from(selection.selectedIds))}
              >
                <Trash2 className="size-3.5" />
                {trashEnabled ? `Move to Trash (${selectedCount})` : `Delete (${selectedCount})`}
              </Button>
            </>
          }
        />
      </div>

      <AlertDialog
        open={Boolean(confirmBatchDeleteIds && confirmBatchDeleteIds.length > 0)}
        onOpenChange={(open) => {
          if (!open) setConfirmBatchDeleteIds(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {trashEnabled
                ? `Move ${displayBatchDeleteIds?.length ?? 0} projects to Trash?`
                : `Delete ${displayBatchDeleteIds?.length ?? 0} projects permanently?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {batchDeletePreviewNames && (
                <span className="mb-1 block font-medium text-foreground">
                  {batchDeletePreviewNames}
                </span>
              )}
              {trashEnabled
                ? trashRetentionDays > 0
                  ? `Selected projects will be kept in Trash for ${trashRetentionDays} days before permanent removal.`
                  : "Selected projects will stay in Trash until restored or deleted forever."
                : "Selected projects and their managed files will be permanently removed. External folders on disk will not be touched."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              size="sm"
              onClick={() => void handleConfirmBatchDelete()}
            >
              {trashEnabled ? "Move to Trash" : "Delete Permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
