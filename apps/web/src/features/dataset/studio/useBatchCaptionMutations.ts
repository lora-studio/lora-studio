import { toast } from "sonner";
import { api } from "@/lib/api";
import { CACHE_KEYS, invalidateCache } from "@/lib/app/query-cache";
import { getErrorMessage } from "@/lib/utils";

interface UseBatchCaptionMutationsParams {
  activeDatasetId: string | null;
  selectedIds: Set<string>;
  loadDatasets: () => Promise<void>;
  loadDatasetContents: (datasetId: string) => Promise<void>;
}

export function useBatchCaptionMutations({
  activeDatasetId,
  selectedIds,
  loadDatasets,
  loadDatasetContents,
}: UseBatchCaptionMutationsParams) {
  const handleBatchTrigger = async (
    action: "prepend" | "append" | "remove",
    triggerWord: string,
    separator: string,
  ) => {
    if (!activeDatasetId || !triggerWord.trim()) return;
    const targetIds = selectedIds.size > 0 ? Array.from(selectedIds) : undefined;
    try {
      const res = await api.batchTriggerWord(activeDatasetId, {
        action,
        trigger_word: triggerWord.trim(),
        separator,
        item_ids: targetIds,
      });
      invalidateCache(CACHE_KEYS.datasets);
      await Promise.all([loadDatasets(), loadDatasetContents(activeDatasetId)]);
      toast.success(`Updated ${res.updated_count} caption(s)`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to update trigger word"));
    }
  };

  const handleBatchReplace = async (
    find: string,
    replace: string,
    opts: { caseSensitive: boolean; useRegex: boolean; dryRun?: boolean },
  ) => {
    if (!activeDatasetId || !find) return undefined;
    const targetIds = selectedIds.size > 0 ? Array.from(selectedIds) : undefined;
    try {
      const res = await api.batchFindReplace(activeDatasetId, {
        find,
        replace,
        case_sensitive: opts.caseSensitive,
        use_regex: opts.useRegex,
        dry_run: opts.dryRun ?? false,
        item_ids: targetIds,
      });
      if (!opts.dryRun) {
        invalidateCache(CACHE_KEYS.datasets);
        await Promise.all([loadDatasets(), loadDatasetContents(activeDatasetId)]);
        toast.success(`Replaced text in ${res.updated_count} caption(s)`);
      }
      return {
        matched_count: res.matched_count ?? res.updated_count,
        preview_samples: res.preview_samples ?? [],
      };
    } catch (err) {
      toast.error(getErrorMessage(err, "Find & replace failed"));
      return undefined;
    }
  };

  const handleBatchClean = async (opts: {
    useDefaultBlacklist: boolean;
    customPhrases: string[];
    deduplicateTags: boolean;
    dryRun?: boolean;
  }) => {
    if (!activeDatasetId) return undefined;
    const targetIds = selectedIds.size > 0 ? Array.from(selectedIds) : undefined;
    try {
      const res = await api.batchCleanCaptions(activeDatasetId, {
        use_default_blacklist: opts.useDefaultBlacklist,
        custom_phrases: opts.customPhrases,
        deduplicate_tags: opts.deduplicateTags,
        normalize_whitespace: true,
        dry_run: opts.dryRun ?? false,
        item_ids: targetIds,
      });
      if (!opts.dryRun) {
        invalidateCache(CACHE_KEYS.datasets);
        await Promise.all([loadDatasets(), loadDatasetContents(activeDatasetId)]);
        toast.success(`Cleaned ${res.updated_count} caption(s)`);
      }
      return {
        matched_count: res.matched_count ?? res.updated_count,
        preview_samples: res.preview_samples ?? [],
      };
    } catch (err) {
      toast.error(getErrorMessage(err, "Caption cleanup failed"));
      return undefined;
    }
  };

  const handleBatchIncludeTrigger = async (includeTrigger: boolean) => {
    if (!activeDatasetId) return;
    const targetIds = selectedIds.size > 0 ? Array.from(selectedIds) : undefined;
    try {
      const res = await api.batchIncludeTrigger(activeDatasetId, {
        include_trigger: includeTrigger,
        item_ids: targetIds,
      });
      invalidateCache(CACHE_KEYS.datasets);
      await Promise.all([loadDatasets(), loadDatasetContents(activeDatasetId)]);
      toast.success(
        `${includeTrigger ? "Enabled" : "Disabled"} trigger on ${res.updated_count} item(s)`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to update trigger setting"));
    }
  };

  const handleUndoBatch = async () => {
    if (!activeDatasetId) return;
    try {
      const res = await api.undoBatchCaptions(activeDatasetId);
      invalidateCache(CACHE_KEYS.datasets);
      await Promise.all([loadDatasets(), loadDatasetContents(activeDatasetId)]);
      toast.success(`Reverted ${res.updated_count} caption(s)`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to undo batch edit"));
    }
  };

  const handleRescanQuality = async () => {
    if (!activeDatasetId) return;
    try {
      const res = await api.analyzeDatasetQuality(activeDatasetId, true);
      await loadDatasetContents(activeDatasetId);
      toast.success(`Analyzed ${res.analyzed_count} image(s) for sharpness & duplicates`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Quality scan failed"));
    }
  };

  return {
    handleBatchTrigger,
    handleBatchIncludeTrigger,
    handleBatchReplace,
    handleBatchClean,
    handleUndoBatch,
    handleRescanQuality,
  };
}
