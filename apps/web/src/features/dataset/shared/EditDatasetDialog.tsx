import { useMemo, useState } from "react";
import { ModalityBadge } from "@/components/ModalityBadge";
import { Button } from "@/components/ui/button";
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
import { DatasetMetadataFields } from "@/features/dataset/shared/DatasetMetadataFields";
import {
  getResolutionOptionsForModality,
  validateTriggerWord,
} from "@/features/dataset/shared/projectFormHelpers";
import type { DatasetSummary, DatasetUpdate } from "@/lib/api";

export interface PendingImportSetup {
  dataset: DatasetSummary;
  importedCount: number;
  inferredSource: string;
  fromManifest: boolean;
}

interface EditDatasetDialogProps {
  dataset: DatasetSummary | null;
  importSetup?: PendingImportSetup | null;
  focusTrigger?: boolean;
  onClose: () => void;
  onUpdate: (datasetId: string, payload: DatasetUpdate) => Promise<void>;
  onDiscardImport?: (datasetId: string) => Promise<void>;
}

interface EditDatasetFormProps {
  dataset: DatasetSummary;
  isImportSetup: boolean;
  focusTrigger?: boolean;
  onClose: () => void;
  onUpdate: (datasetId: string, payload: DatasetUpdate) => Promise<void>;
  onDiscard?: () => Promise<void>;
  busy: boolean;
  setBusy: (value: boolean) => void;
}

function EditDatasetForm({
  dataset,
  isImportSetup,
  focusTrigger = false,
  onClose,
  onUpdate,
  onDiscard,
  busy,
  setBusy,
}: EditDatasetFormProps) {
  const [name, setName] = useState(dataset.name);
  const [triggerWord, setTriggerWord] = useState(dataset.trigger_word);
  const [targetResolution, setTargetResolution] = useState(dataset.target_resolution);
  const [description, setDescription] = useState(dataset.description);
  const [actionKind, setActionKind] = useState<"save" | "discard" | null>(null);

  const resolutionOptions = useMemo(
    () => getResolutionOptionsForModality(dataset.modality, dataset.target_resolution),
    [dataset.modality, dataset.target_resolution],
  );

  const trimmedName = name.trim();
  const trimmedTrigger = triggerWord.trim();
  const trimmedDescription = description.trim();
  const triggerError = validateTriggerWord(triggerWord).error;
  const hasChanges =
    trimmedName !== dataset.name ||
    trimmedTrigger !== dataset.trigger_word ||
    targetResolution !== dataset.target_resolution ||
    trimmedDescription !== dataset.description;

  const canSave = Boolean(trimmedName) && !triggerError && !busy && (isImportSetup || hasChanges);

  const focusTriggerFirst =
    Boolean(focusTrigger) ||
    (isImportSetup && Boolean(dataset.name.trim()) && !dataset.trigger_word.trim());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setActionKind("save");
    try {
      await onUpdate(dataset.id, {
        name: trimmedName,
        trigger_word: trimmedTrigger,
        target_resolution: targetResolution,
        description: trimmedDescription,
      });
      onClose();
    } catch {
      // toast handled by mutation
    } finally {
      setBusy(false);
      setActionKind(null);
    }
  };

  const handleCancelOrDiscard = async () => {
    if (busy) return;
    if (isImportSetup && onDiscard) {
      setBusy(true);
      setActionKind("discard");
      try {
        await onDiscard();
        onClose();
      } catch {
        // toast handled by mutation
      } finally {
        setBusy(false);
        setActionKind(null);
      }
      return;
    }
    onClose();
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)}>
      <FieldGroup>
        <DatasetMetadataFields
          idPrefix="edit-dataset"
          modality={dataset.modality}
          nameLabel="Dataset Name"
          name={name}
          onNameChange={setName}
          nameAutoFocus={!focusTriggerFirst}
          triggerWord={triggerWord}
          onTriggerWordChange={setTriggerWord}
          triggerAutoFocus={focusTriggerFirst}
          triggerHelperText="Applied automatically on training & export — changing it updates outputs instantly without rewriting captions."
          targetResolution={targetResolution}
          onTargetResolutionChange={setTargetResolution}
          resolutionOptions={resolutionOptions}
          description={description}
          onDescriptionChange={setDescription}
          disabled={busy}
        />

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void handleCancelOrDiscard()}
          >
            {actionKind === "discard" && <Spinner className="size-3.5" />}
            {isImportSetup ? "Discard Import" : "Cancel"}
          </Button>
          <Button type="submit" size="sm" disabled={!canSave}>
            {actionKind === "save" && <Spinner className="size-3.5" />}
            {isImportSetup ? "Save & Open Dataset" : "Save Changes"}
          </Button>
        </DialogFooter>
      </FieldGroup>
    </form>
  );
}

export function EditDatasetDialog({
  dataset,
  importSetup,
  focusTrigger = false,
  onClose,
  onUpdate,
  onDiscardImport,
}: EditDatasetDialogProps) {
  const [busy, setBusy] = useState(false);
  const isImportSetup = Boolean(importSetup);

  const [retained, setRetained] = useState<{
    dataset: DatasetSummary;
    importSetup: PendingImportSetup | null;
  } | null>(dataset ? { dataset, importSetup: importSetup ?? null } : null);
  if (
    dataset &&
    (retained?.dataset !== dataset || retained.importSetup !== (importSetup ?? null))
  ) {
    setRetained({ dataset, importSetup: importSetup ?? null });
  }
  const displayDataset = dataset ?? retained?.dataset ?? null;
  const displayImportSetup = dataset ? (importSetup ?? null) : (retained?.importSetup ?? null);
  const displayIsImportSetup = Boolean(displayImportSetup);

  const handleOpenChange = (open: boolean) => {
    if (open || busy) return;
    if (isImportSetup && dataset && onDiscardImport) {
      setBusy(true);
      void onDiscardImport(dataset.id)
        .then(() => {
          onClose();
        })
        .catch(() => {})
        .finally(() => {
          setBusy(false);
        });
      return;
    }
    onClose();
  };

  return (
    <Dialog open={Boolean(dataset)} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span>
              {displayIsImportSetup ? "Complete Collection Setup" : "Edit Dataset Collection"}
            </span>
            {displayDataset && <ModalityBadge modality={displayDataset.modality} />}
          </DialogTitle>
          <DialogDescription>
            {displayImportSetup
              ? `Imported ${displayImportSetup.importedCount} image(s) without complete collection metadata. Confirm the name, trigger word, and target base resolution before opening.`
              : "Update the collection name, trigger word, target resolution, or notes."}
          </DialogDescription>
        </DialogHeader>
        {displayDataset && (
          <EditDatasetForm
            key={`${displayDataset.id}:${displayIsImportSetup ? "import" : "edit"}`}
            dataset={displayDataset}
            isImportSetup={displayIsImportSetup}
            focusTrigger={focusTrigger}
            onClose={onClose}
            onUpdate={onUpdate}
            onDiscard={
              displayIsImportSetup && onDiscardImport
                ? () => onDiscardImport(displayDataset.id)
                : undefined
            }
            busy={busy}
            setBusy={setBusy}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
