import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  api,
  type DatasetAnalyticsResponse,
  type DatasetExportRequest,
  type DatasetItem,
  type DatasetSummary,
} from "@/lib/api";
import { formatFileSize } from "@/lib/format";
import {
  canPickNativeFolder,
  pickNativeFolder,
  revealPathInFileManager,
} from "@/lib/runtime/folder-picker";
import {
  buildDefaultExportName,
  buildDefaultFolderName,
  buildPreviewLayout,
  countCroppedExportItems,
  countMatchingExportItems,
  type ExportFormat,
  type ExportImageFormat,
  type ExportTarget,
  joinExportFolderPath,
  resolveExportBaseName,
  resolveExportFolderName,
} from "./exportDatasetUtils";

interface UseExportDatasetFormParams {
  dataset: DatasetSummary;
  items: DatasetItem[];
  analytics: DatasetAnalyticsResponse | null;
  selectedIds: string[];
  onClose: () => void;
}

export function useExportDatasetForm({
  dataset,
  items,
  analytics,
  selectedIds,
  onClose,
}: UseExportDatasetFormParams) {
  const [format, setFormat] = useState<ExportFormat>("flat");
  const [imageFormat, setImageFormat] = useState<ExportImageFormat>("original");
  const [maxResChoice, setMaxResChoice] = useState<string>("none");
  const [applyCrops, setApplyCrops] = useState(true);
  const [includeExcluded, setIncludeExcluded] = useState(false);
  const [onlyTagged, setOnlyTagged] = useState(false);
  const [renameSequential, setRenameSequential] = useState(false);
  const [includeManifest, setIncludeManifest] = useState(true);
  const [includeTrigger, setIncludeTrigger] = useState(true);
  const [onlySelected, setOnlySelected] = useState(false);
  const [kohyaRepeats, setKohyaRepeats] = useState(10);
  const [customFilename, setCustomFilename] = useState("");
  const [exportDateStr] = useState(() => new Date().toISOString().slice(0, 10).replace(/-/g, ""));
  const [pickingFolder, setPickingFolder] = useState(false);
  const [exportingTarget, setExportingTarget] = useState<ExportTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastFolderResult, setLastFolderResult] = useState<string | null>(null);

  const canExportToFolder = canPickNativeFolder();
  const exporting = exportingTarget !== null;
  const busy = exporting || pickingFolder;

  const handleClose = () => {
    if (busy) return;
    setError(null);
    setLastFolderResult(null);
    onClose();
  };

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const matchingCount = useMemo(
    () =>
      countMatchingExportItems(items, {
        onlySelected,
        selectedSet,
        includeExcluded,
        onlyTagged,
      }),
    [items, onlySelected, selectedSet, includeExcluded, onlyTagged],
  );

  const croppedCount = useMemo(
    () => countCroppedExportItems(items, includeExcluded),
    [items, includeExcluded],
  );

  const defaultExportName = useMemo(
    () => buildDefaultExportName(dataset, matchingCount, format, exportDateStr),
    [dataset, exportDateStr, format, matchingCount],
  );

  const defaultFolderName = useMemo(() => buildDefaultFolderName(dataset), [dataset]);

  const resolvedExportName = useMemo(
    () => resolveExportBaseName(customFilename, defaultExportName),
    [customFilename, defaultExportName],
  );

  const resolvedFolderName = useMemo(
    () => resolveExportFolderName(customFilename, defaultFolderName),
    [customFilename, defaultFolderName],
  );

  const resolvedZipPreview = `${resolvedExportName}.zip`;

  const previewLayout = useMemo(
    () =>
      buildPreviewLayout({
        dataset,
        format,
        imageFormat,
        includeManifest,
        kohyaRepeats,
        renameSequential,
      }),
    [dataset, format, imageFormat, includeManifest, kohyaRepeats, renameSequential],
  );

  const preflightWarnings = useMemo(
    () => (analytics?.warnings ?? []).filter((w) => w.severity !== "info").slice(0, 4),
    [analytics],
  );

  const buildBasePayload = (): DatasetExportRequest => ({
    format,
    image_format: imageFormat,
    apply_crops: applyCrops,
    include_excluded: includeExcluded,
    only_tagged: onlyTagged,
    rename_sequential: renameSequential,
    kohya_repeats: Math.max(1, Math.min(500, Number.isFinite(kohyaRepeats) ? kohyaRepeats : 10)),
    max_resolution: maxResChoice === "none" ? undefined : Number(maxResChoice),
    include_manifest: includeManifest,
    include_trigger: includeTrigger,
    custom_filename: customFilename.trim() || undefined,
    item_ids: onlySelected && selectedIds.length > 0 ? selectedIds : undefined,
  });

  const handleRevealFolder = async (path: string) => {
    try {
      await revealPathInFileManager(path);
    } catch (err) {
      toast.error("Failed to open folder", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleExportZip = async () => {
    if (busy) return;
    setError(null);
    setLastFolderResult(null);
    if (matchingCount === 0) {
      setError("No images match the selected export filters.");
      return;
    }

    setExportingTarget("zip");
    try {
      const res = await api.exportDatasetZip(dataset.id, buildBasePayload(), resolvedZipPreview);
      toast.success(`Exported ${res.filename} (${formatFileSize(res.size)})`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dataset export failed");
    } finally {
      setExportingTarget(null);
    }
  };

  const handleExportFolder = async () => {
    if (busy || !canExportToFolder) return;
    setError(null);
    setLastFolderResult(null);
    if (matchingCount === 0) {
      setError("No images match the selected export filters.");
      return;
    }

    let parentDir: string | null = null;
    setPickingFolder(true);
    try {
      parentDir = await pickNativeFolder({
        title: "Choose parent folder for dataset export",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open folder picker");
      return;
    } finally {
      setPickingFolder(false);
    }
    if (!parentDir) return;

    const destinationPath = joinExportFolderPath(parentDir, resolvedFolderName);
    setExportingTarget("folder");
    try {
      const res = await api.exportDatasetFolder(dataset.id, {
        ...buildBasePayload(),
        destination_path: destinationPath,
      });
      setLastFolderResult(res.output_path);
      toast.success(
        `Exported ${res.exported_count} image(s) (${formatFileSize(res.total_bytes)}) to folder`,
        {
          action: {
            label: "Show in Folder",
            onClick: () => {
              void handleRevealFolder(res.output_path);
            },
          },
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dataset export failed");
    } finally {
      setExportingTarget(null);
    }
  };

  return {
    format,
    setFormat,
    imageFormat,
    setImageFormat,
    maxResChoice,
    setMaxResChoice,
    applyCrops,
    setApplyCrops,
    includeExcluded,
    setIncludeExcluded,
    onlyTagged,
    setOnlyTagged,
    renameSequential,
    setRenameSequential,
    includeManifest,
    setIncludeManifest,
    includeTrigger,
    setIncludeTrigger,
    onlySelected,
    setOnlySelected,
    kohyaRepeats,
    setKohyaRepeats,
    customFilename,
    setCustomFilename,
    canExportToFolder,
    exportingTarget,
    exporting,
    busy,
    error,
    lastFolderResult,
    matchingCount,
    croppedCount,
    defaultExportName,
    defaultFolderName,
    resolvedExportName,
    resolvedFolderName,
    resolvedZipPreview,
    previewLayout,
    preflightWarnings,
    handleClose,
    handleExportZip,
    handleExportFolder,
    handleRevealFolder,
  };
}
