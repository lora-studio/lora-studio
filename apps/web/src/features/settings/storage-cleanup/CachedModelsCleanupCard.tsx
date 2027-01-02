import { Boxes, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import type { CachedHfModelInfo } from "@/lib/api";
import { formatFileSize } from "@/lib/format";

type AgeFilter = "all" | "30" | "60" | "90";
type SortMode = "size" | "oldest";

const AGE_FILTERS: readonly { id: AgeFilter; label: string; minDays: number }[] = [
  { id: "all", label: "All", minDays: 0 },
  { id: "30", label: "30+ days", minDays: 30 },
  { id: "60", label: "60+ days", minDays: 60 },
  { id: "90", label: "90+ days", minDays: 90 },
];

const CATEGORY_LABELS: Record<CachedHfModelInfo["category"], string> = {
  image_models: "Image",
  video_models: "Video",
  helper_models: "VLM / Tool",
};

function formatAgeLabel(model: CachedHfModelInfo): string {
  const prefix = model.last_used_at ? "Used" : "Cached";
  if (model.days_since_used === 0) return `${prefix} today`;
  if (model.days_since_used === 1) return `${prefix} 1 day ago`;
  return `${prefix} ${model.days_since_used} days ago`;
}

interface CachedModelsCleanupCardProps {
  models: CachedHfModelInfo[];
  hfHome: string;
  busy: boolean;
  onDelete: (repoIds: string[]) => Promise<boolean>;
}

export function CachedModelsCleanupCard({
  models,
  hfHome,
  busy,
  onDelete,
}: CachedModelsCleanupCardProps) {
  const [ageFilter, setAgeFilter] = useState<AgeFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("size");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);

  const visibleModels = useMemo(() => {
    const minDays = AGE_FILTERS.find((f) => f.id === ageFilter)?.minDays ?? 0;
    const filtered = models.filter((m) => m.days_since_used >= minDays);
    return [...filtered].sort((a, b) => {
      if (sortMode === "oldest") {
        return b.days_since_used - a.days_since_used || b.size_bytes - a.size_bytes;
      }
      return b.size_bytes - a.size_bytes || a.repo_id.localeCompare(b.repo_id);
    });
  }, [models, ageFilter, sortMode]);

  const eligibleVisible = useMemo(() => visibleModels.filter((m) => !m.in_use), [visibleModels]);
  const selectedModels = useMemo(
    () => models.filter((m) => selected.has(m.repo_id) && !m.in_use),
    [models, selected],
  );
  const selectedBytes = useMemo(
    () => selectedModels.reduce((sum, m) => sum + m.size_bytes, 0),
    [selectedModels],
  );
  const allVisibleSelected =
    eligibleVisible.length > 0 && eligibleVisible.every((m) => selected.has(m.repo_id));

  const toggleOne = (repoId: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(repoId);
      } else {
        next.delete(repoId);
      }
      return next;
    });
  };

  const toggleAllVisible = (checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const m of eligibleVisible) {
        if (checked) {
          next.add(m.repo_id);
        } else {
          next.delete(m.repo_id);
        }
      }
      return next;
    });
  };

  const handleConfirmDelete = async () => {
    setConfirmOpen(false);
    const ids = selectedModels.map((m) => m.repo_id);
    const ok = await onDelete(ids);
    if (ok) {
      setSelected(new Set());
    }
  };

  return (
    <>
      <Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <FieldTitle className="flex items-center gap-1.5 text-xs">
              <Boxes className="size-3.5 text-muted-foreground" />
              Downloaded Models (Managed Cache)
            </FieldTitle>
            <FieldDescription className="text-xs">
              Only models inside <code className="break-all">{hfHome}</code> are listed. External
              ComfyUI/WebUI folders are never touched.
            </FieldDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={busy || selectedModels.length === 0}
            onClick={() => setConfirmOpen(true)}
          >
            {busy ? <Spinner className="size-3.5" /> : <Trash2 className="size-3.5" />}
            {selectedModels.length > 0
              ? `Delete (${selectedModels.length} · ${formatFileSize(selectedBytes)})`
              : "Delete Selected"}
          </Button>
        </div>

        {/* Filter & Sort toolbar */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {AGE_FILTERS.map((filter) => (
              <Button
                key={filter.id}
                type="button"
                size="sm"
                variant={ageFilter === filter.id ? "secondary" : "ghost"}
                className="h-7 px-2.5 text-[11px]"
                onClick={() => setAgeFilter(filter.id)}
              >
                {filter.label}
              </Button>
            ))}
          </div>
          <Select value={sortMode} onValueChange={(v) => v && setSortMode(v as SortMode)}>
            <SelectTrigger size="sm" className="w-36 text-[11px]">
              <SelectValue>{sortMode === "size" ? "Largest first" : "Oldest used"}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="size" className="text-xs">
                Largest first
              </SelectItem>
              <SelectItem value="oldest" className="text-xs">
                Oldest used
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {visibleModels.length === 0 ? (
          <p className="mt-2 rounded-lg border bg-muted/15 px-3 py-4 text-center text-xs text-muted-foreground">
            {models.length === 0
              ? "No cached Hugging Face repositories found in the managed folder."
              : "No cached models match the selected age filter."}
          </p>
        ) : (
          <div className="mt-2 rounded-lg border bg-muted/15">
            <div className="flex items-center justify-between border-b px-3 py-2 text-[11px] text-muted-foreground">
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox
                  checked={allVisibleSelected}
                  disabled={busy || eligibleVisible.length === 0}
                  onCheckedChange={(v) => toggleAllVisible(v === true)}
                />
                <span>
                  Select all eligible ({eligibleVisible.length} of {visibleModels.length})
                </span>
              </label>
              <span>Size</span>
            </div>
            <div className="max-h-72 divide-y overflow-y-auto">
              {visibleModels.map((model) => (
                <label
                  key={model.repo_id}
                  className="flex items-start justify-between gap-3 px-3 py-2 text-xs hover:bg-muted/30"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Checkbox
                      checked={!model.in_use && selected.has(model.repo_id)}
                      disabled={busy || model.in_use}
                      onCheckedChange={(v) => toggleOne(model.repo_id, v === true)}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="truncate font-mono text-[11px] font-medium text-foreground"
                          title={model.repo_id}
                        >
                          {model.repo_id}
                        </span>
                        <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                          {CATEGORY_LABELS[model.category]}
                        </Badge>
                        {model.in_use && (
                          <Badge
                            variant="outline"
                            className="h-4 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
                          >
                            In use
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                        <span>{formatAgeLabel(model)}</span>
                        {model.use_count > 0 && (
                          <span>
                            · {model.use_count} use{model.use_count === 1 ? "" : "s"}
                          </span>
                        )}
                        {model.referenced_by_jobs > 0 && (
                          <span>
                            · Used by {model.referenced_by_jobs} run
                            {model.referenced_by_jobs === 1 ? "" : "s"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 font-medium text-foreground tabular-nums">
                    {formatFileSize(model.size_bytes)}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
      </Field>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {selectedModels.length} cached model
              {selectedModels.length === 1 ? "" : "s"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes {formatFileSize(selectedBytes)} from the managed HF cache.
              Models can be re-downloaded later if needed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="max-h-36 overflow-y-auto rounded-md border bg-muted/30 p-2 font-mono text-[11px]">
            {selectedModels.map((m) => (
              <div key={m.repo_id} className="flex justify-between gap-2 py-0.5">
                <span className="truncate">{m.repo_id}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {formatFileSize(m.size_bytes)}
                </span>
              </div>
            ))}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void handleConfirmDelete()}>
              Delete {formatFileSize(selectedBytes)}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
