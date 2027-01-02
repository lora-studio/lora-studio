import { cn } from "cn";
import {
  CheckCircle2,
  Copy,
  Download,
  Flame,
  FolderOpen,
  HeartPulse,
  MoreHorizontal,
  PackageCheck,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ModalityBadge } from "@/components/ModalityBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ProjectStep } from "@/features/project/ProjectStepper";
import { getProjectStatus } from "@/features/project/projectStatus";
import type { DatasetSummary } from "@/lib/api";
import { formatRelativeDate } from "@/lib/format";
import { getModalityTheme } from "@/lib/theme/modality-theme";

interface ProjectCardProps {
  project: DatasetSummary;
  onOpenProject: (projectId: string, step: ProjectStep) => void;
  onEditProject: (project: DatasetSummary) => void;
  onDeleteProject: (project: DatasetSummary) => void;
  onOpenExportArchive: (projectId: string) => void;
  onTogglePin: (project: DatasetSummary) => void;
  isPinPending?: boolean;
  trashEnabled?: boolean;
  isSelected?: boolean;
  hasAnySelection?: boolean;
  isMultiSelected?: boolean;
  selectedCount?: number;
  allSelectedPinned?: boolean;
  onSelect?: (projectId: string, opts: { multi: boolean; range: boolean }) => void;
  onBatchTogglePin?: (pinned: boolean) => void;
  onBatchDelete?: () => void;
}

const MINI_STAGE_LABELS = ["Data", "Health", "Train", "Export"] as const;

export function ProjectCard({
  project,
  onOpenProject,
  onEditProject,
  onDeleteProject,
  onOpenExportArchive,
  onTogglePin,
  isPinPending = false,
  trashEnabled = true,
  isSelected = false,
  hasAnySelection = false,
  isMultiSelected = false,
  selectedCount = 0,
  allSelectedPinned = false,
  onSelect,
  onBatchTogglePin,
  onBatchDelete,
}: ProjectCardProps) {
  const isPinned = Boolean(project.pinned);
  const activeItems = Math.max(0, project.item_count - project.excluded_count);
  const runCount = project.run_count ?? 0;
  const artifactCount = project.artifact_count ?? 0;
  const activeRunCount = project.active_run_count ?? 0;
  const isDataDone = project.item_count > 0;
  const isPrepareDone = activeItems > 0 && project.tagged_count >= activeItems;
  const isTrainDone = artifactCount > 0;
  const stageFlags = [isDataDone, isPrepareDone, isTrainDone, isTrainDone];
  const hasTrigger = project.trigger_word.trim().length > 0;
  const updatedLabel = formatRelativeDate(project.updated_at);
  const status = getProjectStatus(project);
  const modalityTheme = getModalityTheme(project.modality);

  const handleCopyTrigger = () => {
    void navigator.clipboard.writeText(project.trigger_word);
    toast.success(`Copied "${project.trigger_word}"`);
  };

  const statusBadge =
    status === "training" ? (
      <Badge
        variant="secondary"
        className="h-5 gap-1 bg-sky-500/15 px-1.5 text-[10px] text-sky-700 dark:text-sky-300"
      >
        <span className="size-1.5 animate-pulse rounded-full bg-sky-500" aria-hidden="true" />
        Training
      </Badge>
    ) : status === "trained" ? (
      <Badge
        variant="secondary"
        className="h-5 bg-emerald-500/15 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
      >
        {artifactCount} LoRA ready
      </Badge>
    ) : status === "ready" ? (
      <Badge variant="secondary" className="h-5 bg-primary/15 px-1.5 text-[10px] text-primary">
        Ready to train
      </Badge>
    ) : (
      <Badge variant="outline" className="h-5 px-1.5 text-[10px] text-muted-foreground">
        Draft
      </Badge>
    );

  const renderMenuItems = (
    Item: typeof DropdownMenuItem | typeof ContextMenuItem,
    Separator: typeof DropdownMenuSeparator | typeof ContextMenuSeparator,
  ) =>
    isMultiSelected && onBatchTogglePin && onBatchDelete ? (
      <>
        <Item onClick={() => onBatchTogglePin(!allSelectedPinned)}>
          {allSelectedPinned ? <PinOff /> : <Pin />}
          {allSelectedPinned ? `Unpin ${selectedCount} Projects` : `Pin ${selectedCount} Projects`}
        </Item>
        <Separator />
        <Item variant="destructive" onClick={onBatchDelete}>
          <Trash2 />
          {trashEnabled
            ? `Move ${selectedCount} Projects to Trash...`
            : `Delete ${selectedCount} Projects...`}
        </Item>
      </>
    ) : (
      <>
        <Item onClick={() => onOpenProject(project.id, "data")}>
          <FolderOpen />
          Open Project
        </Item>
        <Item disabled={!isDataDone} onClick={() => onOpenProject(project.id, "health")}>
          <HeartPulse />
          Dataset Health
        </Item>
        <Item disabled={!isDataDone} onClick={() => onOpenProject(project.id, "train")}>
          <Flame />
          Train LoRA
        </Item>
        <Item disabled={!isDataDone} onClick={() => onOpenProject(project.id, "export")}>
          <PackageCheck />
          Test &amp; Export
        </Item>
        <Separator />
        <Item disabled={isPinPending} onClick={() => onTogglePin(project)}>
          {isPinned ? <PinOff /> : <Pin />}
          {isPinned ? "Unpin Project" : "Pin Project"}
        </Item>
        <Item onClick={() => onEditProject(project)}>
          <Pencil />
          Edit Project Settings...
        </Item>
        <Item disabled={!isDataDone} onClick={() => onOpenExportArchive(project.id)}>
          <Download />
          Export Dataset Archive...
        </Item>
        {hasTrigger && (
          <Item onClick={handleCopyTrigger}>
            <Copy />
            Copy Trigger Word
          </Item>
        )}
        <Separator />
        <Item variant="destructive" onClick={() => onDeleteProject(project)}>
          <Trash2 />
          {trashEnabled ? "Move to Trash..." : "Delete Project..."}
        </Item>
      </>
    );

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <Card
            size="sm"
            data-project-card-id={project.id}
            aria-selected={isSelected}
            className={cn(
              "group relative h-full gap-3 overflow-visible py-4 transition select-none focus-within:ring-2",
              isSelected
                ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                : isPinned
                  ? "ring-primary/40"
                  : "",
              !isSelected && modalityTheme.cardHoverClass,
            )}
          />
        }
      >
        {onSelect && (
          <div
            data-marquee-ignore="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className={cn(
              "absolute -top-2 -left-2 z-20 transition-opacity duration-150",
              isSelected || hasAnySelection
                ? "opacity-100"
                : "opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100",
            )}
          >
            <Checkbox
              aria-label={`Select ${project.name}`}
              checked={isSelected}
              onCheckedChange={() => onSelect(project.id, { multi: true, range: false })}
              className="size-5 rounded-full border-[1.5px] border-border bg-background/95 shadow-sm transition-all duration-150 hover:scale-105 hover:border-primary/70 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/60 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
            />
          </div>
        )}

        <button
          type="button"
          aria-label={`Open project ${project.name}`}
          onClick={(e) => {
            if (onSelect && (e.ctrlKey || e.metaKey)) {
              onSelect(project.id, { multi: true, range: false });
              return;
            }
            if (onSelect && e.shiftKey) {
              onSelect(project.id, { multi: false, range: true });
              return;
            }
            if (onSelect && hasAnySelection) {
              onSelect(project.id, { multi: true, range: false });
              return;
            }
            onOpenProject(project.id, "data");
          }}
          onDoubleClick={() => onOpenProject(project.id, "data")}
          className="absolute inset-0 z-0 cursor-pointer rounded-xl outline-none"
        />

        <CardHeader className="flex flex-col items-stretch gap-2.5 px-4 pb-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <ModalityBadge modality={project.modality} />
              {statusBadge}
            </div>

            <div className="relative z-10 -mr-1.5 flex shrink-0 items-center gap-0.5">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={isPinPending}
                      aria-pressed={isPinned}
                      aria-label={`Pin ${project.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePin(project);
                      }}
                      className={cn(
                        "transition-opacity",
                        isPinned
                          ? "text-primary opacity-100 hover:text-primary"
                          : "text-muted-foreground opacity-45 hover:text-foreground sm:opacity-0 sm:group-hover:opacity-75 focus-visible:opacity-100",
                      )}
                    />
                  }
                >
                  <Pin className={cn("size-3.5", isPinned && "fill-current")} aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent>{isPinned ? "Unpin project" : "Pin project"}</TooltipContent>
              </Tooltip>

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Actions for ${project.name}`}
                      title="Project actions"
                      onClick={(e) => e.stopPropagation()}
                      className="shrink-0 text-muted-foreground opacity-70 transition-opacity hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                    />
                  }
                >
                  <MoreHorizontal className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  {renderMenuItems(DropdownMenuItem, DropdownMenuSeparator)}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <div className="min-w-0 space-y-1">
            <CardTitle
              title={project.name}
              className={cn(
                "min-w-0 truncate text-sm leading-snug font-semibold",
                modalityTheme.cardTitleHoverClass,
              )}
            >
              {project.name}
            </CardTitle>
            {project.description ? (
              <CardDescription
                title={project.description}
                className="line-clamp-1 h-4 text-xs leading-4"
              >
                {project.description}
              </CardDescription>
            ) : (
              <CardDescription className="line-clamp-1 h-4 text-xs leading-4 text-muted-foreground/65">
                No description
              </CardDescription>
            )}
          </div>
        </CardHeader>

        <CardContent className="flex flex-1 flex-col gap-3 px-4 pt-0">
          <div className="grid grid-cols-4 gap-1.5" aria-label="Project pipeline progress">
            {MINI_STAGE_LABELS.map((label, idx) => {
              const done = stageFlags[idx];
              return (
                <div key={label} className="space-y-1">
                  <div
                    className={cn(
                      "h-1 rounded-full",
                      done
                        ? "bg-emerald-500"
                        : idx === 2 && activeRunCount > 0
                          ? "animate-pulse bg-sky-500"
                          : "bg-muted",
                    )}
                  />
                  <div className="flex h-3.5 items-center gap-1 text-[10px] leading-none font-medium text-muted-foreground">
                    {done && (
                      <CheckCircle2
                        className="size-2.5 shrink-0 text-emerald-500"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{label}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-muted-foreground">
            <span className="min-w-0 truncate">
              {project.item_count} {modalityTheme.itemUnitShort} · {project.tagged_count} captioned
              · {runCount} runs
            </span>
            {hasTrigger ? (
              <Badge
                variant="secondary"
                title={project.trigger_word}
                className="h-4.5 max-w-28 shrink-0 px-1.5 text-[10px]"
              >
                <span className="truncate">{project.trigger_word}</span>
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="h-4.5 shrink-0 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
              >
                No trigger
              </Badge>
            )}
          </div>

          <div
            className="mt-auto flex items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-[11px] text-muted-foreground/85"
            title={project.updated_at}
          >
            <span className="tabular-nums">{project.target_resolution}px</span>
            <span className="truncate">
              {updatedLabel ? `Updated ${updatedLabel}` : "Just created"}
            </span>
          </div>
        </CardContent>
      </ContextMenuTrigger>

      <ContextMenuContent className="w-52">
        {renderMenuItems(ContextMenuItem, ContextMenuSeparator)}
      </ContextMenuContent>
    </ContextMenu>
  );
}
