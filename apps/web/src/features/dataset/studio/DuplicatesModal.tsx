import { cn } from "cn";
import { CheckCircle2, Copy, EyeOff, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { SkeletonRegion } from "@/components/SkeletonRegion";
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
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Spinner } from "@/components/ui/spinner";
import { DuplicateClusterCard } from "@/features/dataset/studio/DuplicateClusterCard";
import { useRetainedValue } from "@/hooks/useRetainedValue";
import { api, type DuplicateGroup, type DuplicatesResponse } from "@/lib/api";
import { CACHE_KEYS, invalidateCache } from "@/lib/app/query-cache";
import { getModalityTheme } from "@/lib/theme/modality-theme";
import { getErrorMessage } from "@/lib/utils";

interface DuplicatesModalProps {
  open: boolean;
  datasetId: string;
  onClose: () => void;
  onChanged: () => void;
}

interface PendingDeleteRequest {
  scope: "group" | "all";
  groupId?: string;
  itemIds: string[];
}

function pruneDuplicateItems(
  prev: DuplicatesResponse | null,
  removedIds: Set<string>,
): DuplicatesResponse | null {
  if (!prev) return prev;
  const groups = prev.groups
    .map((group) => {
      const items = group.items.filter((it) => !removedIds.has(it.item_id));
      if (items.length < 2) return null;
      const recommendedKeepId = items.some((it) => it.item_id === group.recommended_keep_id)
        ? group.recommended_keep_id
        : items[0].item_id;
      return {
        ...group,
        recommended_keep_id: recommendedKeepId,
        items,
      };
    })
    .filter((group): group is DuplicateGroup => group !== null);

  return {
    ...prev,
    total_groups: groups.length,
    total_duplicate_items: groups.reduce((acc, g) => acc + Math.max(0, g.items.length - 1), 0),
    groups,
  };
}

function getActionableIdsForGroup(group: DuplicateGroup): string[] {
  return group.items
    .filter((it) => it.item_id !== group.recommended_keep_id && it.status !== "excluded")
    .map((it) => it.item_id);
}

function getActionableIdsForAllGroups(data: DuplicatesResponse | null): string[] {
  if (!data) return [];
  const ids: string[] = [];
  for (const group of data.groups) {
    ids.push(...getActionableIdsForGroup(group));
  }
  return Array.from(new Set(ids));
}

export function DuplicatesModal({ open, datasetId, onClose, onChanged }: DuplicatesModalProps) {
  const [threshold, setThreshold] = useState(8);
  const [appliedThreshold, setAppliedThreshold] = useState(8);
  const [loading, setLoading] = useState(false);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDeleteRequest | null>(null);
  const [data, setData] = useState<DuplicatesResponse | null>(null);
  const scanSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const applying = applyingKey !== null;
  const displayPendingDelete = useRetainedValue(pendingDelete);
  const deleteCount = displayPendingDelete?.itemIds.length ?? 0;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      scanSeqRef.current += 1;
    };
  }, []);

  const scan = useCallback(
    async (dist: number, options?: { silent?: boolean }) => {
      const seq = ++scanSeqRef.current;
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
      }
      try {
        const res = await api.getDatasetDuplicates(datasetId, dist);
        if (!mountedRef.current || seq !== scanSeqRef.current) return;
        setData(res);
      } catch (err) {
        if (!mountedRef.current || seq !== scanSeqRef.current) return;
        toast.error(getErrorMessage(err, "Failed to scan duplicates"));
      } finally {
        if (!silent && mountedRef.current && seq === scanSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [datasetId],
  );

  useEffect(() => {
    if (!open) {
      scanSeqRef.current += 1;
      return;
    }
    let active = true;
    const seq = ++scanSeqRef.current;

    async function runScan() {
      setLoading(true);
      try {
        const res = await api.getDatasetDuplicates(datasetId, appliedThreshold);
        if (!active || !mountedRef.current || seq !== scanSeqRef.current) return;
        setData(res);
      } catch (err) {
        if (!active || !mountedRef.current || seq !== scanSeqRef.current) return;
        toast.error(getErrorMessage(err, "Failed to scan duplicates"));
      } finally {
        if (active && mountedRef.current && seq === scanSeqRef.current) {
          setLoading(false);
        }
      }
    }

    void runScan();
    return () => {
      active = false;
      scanSeqRef.current += 1;
    };
  }, [open, datasetId, appliedThreshold]);

  const excludeGroupExtras = async (group: DuplicateGroup) => {
    const toExclude = getActionableIdsForGroup(group);
    if (toExclude.length === 0) {
      toast.info("Extra copies in this group are already excluded");
      return;
    }
    setApplyingKey(`exclude:${group.group_id}`);
    try {
      await api.batchSetItemStatus(datasetId, { status: "excluded", item_ids: toExclude });
      setData((prev) => pruneDuplicateItems(prev, new Set(toExclude)));
      invalidateCache(CACHE_KEYS.datasets);
      toast.success(`Excluded ${toExclude.length} duplicate(s), kept sharpest copy`);
      onChanged();
      await scan(appliedThreshold, { silent: true });
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to exclude duplicates"));
    } finally {
      if (mountedRef.current) setApplyingKey(null);
    }
  };

  const excludeAllExtras = async () => {
    const toExclude = getActionableIdsForAllGroups(data);
    if (toExclude.length === 0) {
      toast.info("All extra duplicates are already excluded");
      return;
    }
    setApplyingKey("exclude:all");
    try {
      const res = await api.batchSetItemStatus(datasetId, {
        status: "excluded",
        item_ids: toExclude,
      });
      setData((prev) => pruneDuplicateItems(prev, new Set(toExclude)));
      invalidateCache(CACHE_KEYS.datasets);
      toast.success(`Excluded ${res.updated_count} duplicate image(s)`);
      onChanged();
      await scan(appliedThreshold, { silent: true });
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to exclude duplicates"));
    } finally {
      if (mountedRef.current) setApplyingKey(null);
    }
  };

  const requestDeleteGroupExtras = (group: DuplicateGroup) => {
    const itemIds = getActionableIdsForGroup(group);
    if (itemIds.length === 0) {
      toast.info("No extra copies left to delete in this group");
      return;
    }
    setPendingDelete({ scope: "group", groupId: group.group_id, itemIds });
  };

  const requestDeleteAllExtras = () => {
    const itemIds = getActionableIdsForAllGroups(data);
    if (itemIds.length === 0) {
      toast.info("No extra duplicates left to delete");
      return;
    }
    setPendingDelete({ scope: "all", itemIds });
  };

  const confirmDeleteExtras = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    setApplyingKey(target.scope === "all" ? "delete:all" : `delete:${target.groupId}`);
    try {
      const res = await api.deleteItems(datasetId, target.itemIds);
      setData((prev) => pruneDuplicateItems(prev, new Set(target.itemIds)));
      invalidateCache(CACHE_KEYS.datasets);
      invalidateCache(CACHE_KEYS.storageOverview);
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      toast.success(`Removed ${res.updated_count} duplicate image(s)`);
      onChanged();
      await scan(appliedThreshold, { silent: true });
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to delete duplicates"));
    } finally {
      if (mountedRef.current) setApplyingKey(null);
    }
  };

  const handleRescan = () => {
    if (threshold !== appliedThreshold) {
      setAppliedThreshold(threshold);
    } else {
      void scan(threshold);
    }
  };

  const actionableExtraCount = getActionableIdsForAllGroups(data).length;
  const showInitialSkeleton = loading && data === null;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !applying && !pendingDelete) onClose();
        }}
      >
        <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-11">
            <DialogTitle className="flex items-center gap-2">
              <Copy className={cn("size-4", getModalityTheme("image").iconClass)} />
              Duplicate &amp; Near-Duplicate Cleaner
            </DialogTitle>
            <DialogDescription>
              Groups exact SHA-256 matches and perceptually similar frames (dHash) so you can keep
              only the sharpest, highest-resolution shot.
            </DialogDescription>
          </DialogHeader>

          <div className="shrink-0 border-b bg-muted/20 px-5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-48 flex-1 items-center gap-3">
                <span className="shrink-0 text-xs font-medium">
                  Similarity tolerance:{" "}
                  <span className="tabular-nums text-primary">{threshold}</span>
                </span>
                <Slider
                  min={0}
                  max={18}
                  step={1}
                  value={[threshold]}
                  onValueChange={(vals) => {
                    const next = Array.isArray(vals) ? vals[0] : vals;
                    if (typeof next === "number") setThreshold(next);
                  }}
                  onValueCommitted={(vals) => {
                    const next = Array.isArray(vals) ? vals[0] : vals;
                    if (typeof next === "number") setAppliedThreshold(next);
                  }}
                  className="max-w-44"
                />
                <span className="hidden text-[11px] text-muted-foreground sm:inline">
                  {threshold === 0
                    ? "Exact only"
                    : threshold <= 6
                      ? "Strict"
                      : threshold <= 10
                        ? "Balanced"
                        : "Loose"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={loading || applying}
                  onClick={handleRescan}
                >
                  {loading ? <Spinner className="size-3" /> : <RefreshCw className="size-3" />}
                  Rescan
                </Button>
                {actionableExtraCount > 0 && (
                  <>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={loading || applying}
                      onClick={() => void excludeAllExtras()}
                    >
                      {applyingKey === "exclude:all" ? (
                        <Spinner className="size-3" />
                      ) : (
                        <EyeOff className="size-3" />
                      )}
                      Exclude All ({actionableExtraCount})
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="destructive"
                      disabled={loading || applying}
                      onClick={requestDeleteAllExtras}
                    >
                      {applyingKey === "delete:all" ? (
                        <Spinner className="size-3" />
                      ) : (
                        <Trash2 className="size-3" />
                      )}
                      Delete All ({actionableExtraCount})
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div
            aria-busy={loading || applying}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 [scrollbar-width:thin]"
          >
            {showInitialSkeleton ? (
              <SkeletonRegion
                label="Scanning perceptual hashes and sharpness..."
                className="space-y-3"
              >
                <p className="text-xs text-muted-foreground">
                  Scanning perceptual hashes &amp; sharpness...
                </p>
                {[0, 1].map((groupIdx) => (
                  <Card key={groupIdx} size="sm">
                    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Skeleton className="h-4 w-36" />
                        <Skeleton className="h-4.5 w-20 rounded-full" />
                      </div>
                      <Skeleton className="h-6 w-28 rounded-md" />
                    </CardHeader>
                    <CardContent className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                      {[0, 1, 2, 3].map((cardIdx) => (
                        <div key={cardIdx} className="min-w-0 overflow-hidden rounded-lg border">
                          <Skeleton className="aspect-square w-full rounded-none" />
                          <div className="space-y-1 p-2">
                            <Skeleton className="h-3.5 w-3/4" />
                            <div className="flex items-center justify-between gap-2">
                              <Skeleton className="h-3 w-12" />
                              <Skeleton className="h-3 w-10" />
                            </div>
                            <Skeleton className="h-3 w-16" />
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                ))}
              </SkeletonRegion>
            ) : !data || data.groups.length === 0 ? (
              <Empty
                className={cn(
                  "my-4 border border-dashed border-border/70 p-8 transition-opacity",
                  loading && "opacity-60",
                )}
              >
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <CheckCircle2 className="text-emerald-500" />
                  </EmptyMedia>
                  <EmptyTitle className="text-sm">No duplicates found</EmptyTitle>
                  <EmptyDescription className="text-xs">
                    Every image is visually distinct at tolerance {threshold}. Increase the slider
                    to catch looser pose/angle repeats.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className={cn("space-y-3 transition-opacity", loading && "opacity-60")}>
                {data.groups.map((group, idx) => (
                  <DuplicateClusterCard
                    key={group.group_id}
                    group={group}
                    index={idx}
                    applying={applying}
                    applyingKey={applyingKey}
                    onExcludeGroup={(target) => void excludeGroupExtras(target)}
                    onDeleteGroup={requestDeleteGroupExtras}
                  />
                ))}
              </div>
            )}
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t bg-muted/40 px-5 py-3">
            <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={applying}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(next) => {
          if (!next && !applying) setPendingDelete(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remove {deleteCount} duplicate {deleteCount === 1 ? "image" : "images"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteCount === 1
                ? "This duplicate image and its caption"
                : "These duplicate images and their captions"}{" "}
              will be permanently removed from this dataset while keeping the sharpest copy.
              External folders on disk will not be touched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              size="sm"
              onClick={() => void confirmDeleteExtras()}
            >
              Remove {deleteCount === 1 ? "Image" : "Images"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
