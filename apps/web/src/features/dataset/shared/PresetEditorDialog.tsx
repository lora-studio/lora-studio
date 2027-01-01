import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

export interface PresetMetaDraft {
  name: string;
  description: string;
}

interface PresetEditorDialogProps {
  open: boolean;
  mode: "create" | "edit";
  initialName?: string;
  initialDescription?: string;
  saving?: boolean;
  onClose: () => void;
  onSubmit: (meta: PresetMetaDraft) => Promise<void> | void;
}

export function PresetEditorDialog({
  open,
  mode,
  initialName = "",
  initialDescription = "",
  saving = false,
  onClose,
  onSubmit,
}: PresetEditorDialogProps) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [prevSyncKey, setPrevSyncKey] = useState(`${open}:${initialName}:${initialDescription}`);
  const syncKey = `${open}:${initialName}:${initialDescription}`;
  if (syncKey !== prevSyncKey) {
    setPrevSyncKey(syncKey);
    if (open) {
      setName(initialName);
      setDescription(initialDescription);
    }
  }

  const trimmedName = name.trim();
  const canSubmit = trimmedName.length > 0 && !saving;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    await onSubmit({ name: trimmedName, description: description.trim() });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {mode === "create" ? "Save as New Preset" : "Edit Preset Details"}
            </DialogTitle>
            <DialogDescription>
              {mode === "create"
                ? "Save your current settings as a reusable preset stored locally."
                : "Update the display name and short hint shown for this preset."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <Field>
              <FieldLabel htmlFor="preset-editor-name" className="text-xs">
                Preset Name
              </FieldLabel>
              <Input
                id="preset-editor-name"
                value={name}
                maxLength={80}
                autoFocus
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Soft Portrait 12GB"
                className="text-xs"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="preset-editor-desc" className="text-xs">
                Description / Hint (optional)
              </FieldLabel>
              <Input
                id="preset-editor-desc"
                value={description}
                maxLength={300}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief note about what this preset is tuned for"
                className="text-xs"
              />
            </Field>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!canSubmit}>
              {saving && <Spinner className="size-3.5" />}
              {mode === "create" ? "Save Preset" : "Save Changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
