import { AlertTriangle, CheckCircle2, Download, FolderOpen, FolderOutput } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import type { DatasetAnalyticsResponse, DatasetItem, DatasetSummary } from "@/lib/api";
import { ExportDatasetOptionsFields } from "./ExportDatasetOptionsFields";
import { useExportDatasetForm } from "./useExportDatasetForm";

interface ExportDatasetModalProps {
  open: boolean;
  dataset: DatasetSummary;
  items: DatasetItem[];
  analytics: DatasetAnalyticsResponse | null;
  selectedIds: string[];
  onClose: () => void;
}

export function ExportDatasetModal({
  open,
  dataset,
  items,
  analytics,
  selectedIds,
  onClose,
}: ExportDatasetModalProps) {
  const form = useExportDatasetForm({ dataset, items, analytics, selectedIds, onClose });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) form.handleClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Export Prepared Dataset</DialogTitle>
          <DialogDescription>
            Package &ldquo;{dataset.name}&rdquo; with captions, saved crops, and an optional LoRA
            Studio manifest for instant re-import.
          </DialogDescription>
        </DialogHeader>

        <FieldGroup className="gap-4">
          {form.preflightWarnings.length > 0 && (
            <Alert className="border-amber-500/35 bg-amber-500/5">
              <AlertTriangle className="text-amber-500" />
              <AlertTitle className="text-xs text-amber-600 dark:text-amber-400">
                Pre-flight Dataset Checks ({form.preflightWarnings.length})
              </AlertTitle>
              <AlertDescription className="mt-1 space-y-0.5 text-[11px]">
                {form.preflightWarnings.map((w) => (
                  <div key={w.code}>• {w.title}</div>
                ))}
              </AlertDescription>
            </Alert>
          )}

          <ExportDatasetOptionsFields
            format={form.format}
            imageFormat={form.imageFormat}
            maxResChoice={form.maxResChoice}
            kohyaRepeats={form.kohyaRepeats}
            customFilename={form.customFilename}
            defaultExportName={
              form.canExportToFolder ? form.defaultFolderName : form.defaultExportName
            }
            canExportToFolder={form.canExportToFolder}
            applyCrops={form.applyCrops}
            croppedCount={form.croppedCount}
            onlyTagged={form.onlyTagged}
            includeExcluded={form.includeExcluded}
            renameSequential={form.renameSequential}
            includeManifest={form.includeManifest}
            includeTrigger={form.includeTrigger}
            triggerWord={dataset.trigger_word}
            onlySelected={form.onlySelected}
            selectedCount={selectedIds.length}
            exporting={form.busy}
            onFormatChange={form.setFormat}
            onImageFormatChange={form.setImageFormat}
            onMaxResChange={form.setMaxResChoice}
            onKohyaRepeatsChange={form.setKohyaRepeats}
            onCustomFilenameChange={form.setCustomFilename}
            onApplyCropsChange={form.setApplyCrops}
            onOnlyTaggedChange={form.setOnlyTagged}
            onIncludeExcludedChange={form.setIncludeExcluded}
            onRenameSequentialChange={form.setRenameSequential}
            onIncludeManifestChange={form.setIncludeManifest}
            onIncludeTriggerChange={form.setIncludeTrigger}
            onOnlySelectedChange={form.setOnlySelected}
          />

          <Card size="sm" className="bg-muted/30">
            <CardContent className="space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[11px] text-muted-foreground">Output preview</div>
                  <div className="truncate font-mono text-[11px] font-medium text-primary">
                    {form.canExportToFolder
                      ? `${form.resolvedFolderName}/`
                      : form.resolvedZipPreview}
                  </div>
                  <div className="truncate font-mono text-[11px] text-foreground">
                    {form.previewLayout}
                  </div>
                </div>
                <Badge
                  variant={form.matchingCount > 0 ? "secondary" : "outline"}
                  className="shrink-0 tabular-nums"
                >
                  {form.matchingCount} / {dataset.item_count} img
                </Badge>
              </div>
            </CardContent>
          </Card>

          {form.error && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertDescription className="text-xs">{form.error}</AlertDescription>
            </Alert>
          )}

          {form.lastFolderResult && (
            <Alert className="border-emerald-500/35 bg-emerald-500/10">
              <CheckCircle2 className="text-emerald-500" />
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="min-w-0 flex-1">
                  Exported to <span className="font-mono break-all">{form.lastFolderResult}</span>
                </span>
                {form.canExportToFolder && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (form.lastFolderResult) {
                        void form.handleRevealFolder(form.lastFolderResult);
                      }
                    }}
                  >
                    <FolderOpen className="size-3.5" />
                    Show in Folder
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}
        </FieldGroup>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={form.handleClose}
            disabled={form.busy}
          >
            {form.lastFolderResult ? "Done" : "Cancel"}
          </Button>
          {form.canExportToFolder && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={form.busy || form.matchingCount === 0}
              onClick={() => void form.handleExportFolder()}
            >
              {form.exportingTarget === "folder" ? (
                <>
                  <Spinner className="size-3.5" />
                  Exporting...
                </>
              ) : (
                <>
                  <FolderOutput className="size-3.5" />
                  Export to Folder...
                </>
              )}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            disabled={form.busy || form.matchingCount === 0}
            onClick={() => void form.handleExportZip()}
          >
            {form.exportingTarget === "zip" ? (
              <>
                <Spinner className="size-3.5" />
                Exporting...
              </>
            ) : (
              <>
                <Download className="size-3.5" />
                Download ZIP
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
