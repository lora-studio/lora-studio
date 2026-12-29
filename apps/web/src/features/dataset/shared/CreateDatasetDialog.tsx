import { cn } from "cn";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { DatasetMetadataFields } from "@/features/dataset/shared/DatasetMetadataFields";
import {
  getResolutionOptionsForModality,
  validateTriggerWord,
} from "@/features/dataset/shared/projectFormHelpers";
import { getModalityTheme, PROJECT_MODALITY_ORDER } from "@/lib/theme/modality-theme";

interface CreateDatasetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (payload: {
    name: string;
    trigger_word: string;
    target_resolution: number;
    description: string;
    modality: "image" | "video";
  }) => Promise<void>;
}

export function CreateDatasetDialog({ open, onOpenChange, onCreate }: CreateDatasetDialogProps) {
  const [modality, setModality] = useState<"image" | "video">("image");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [trigger, setTrigger] = useState("");
  const [resolution, setResolution] = useState(1024);
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const resetOnCloseRef = useRef(false);

  const resetForm = () => {
    setModality("image");
    setName("");
    setNameTouched(false);
    setTrigger("");
    setResolution(1024);
    setDescription("");
  };

  const resolutionOptions = getResolutionOptionsForModality(modality);
  const nameInvalid = nameTouched && !name.trim();
  const triggerError = validateTriggerWord(trigger).error;
  const canSubmit = Boolean(name.trim()) && !triggerError && !submitting;

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen && resetOnCloseRef.current) {
      resetOnCloseRef.current = false;
      resetForm();
    }
    onOpenChange(nextOpen);
  };

  const handleModalityChange = (next: "image" | "video") => {
    if (next === modality) return;
    setModality(next);
    setResolution(next === "video" ? 720 : 1024);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameTouched(true);
      return;
    }
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        trigger_word: trigger.trim(),
        target_resolution: resolution,
        description: description.trim(),
        modality,
      });
      resetOnCloseRef.current = true;
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={handleOpenChange}
      onOpenChangeComplete={(nextOpen) => {
        if (!nextOpen) {
          if (resetOnCloseRef.current) {
            resetOnCloseRef.current = false;
            resetForm();
          } else {
            setNameTouched(false);
          }
        }
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New LoRA Project</DialogTitle>
          <DialogDescription>
            {modality === "video"
              ? "Create a workspace to curate video clips, caption motion, train weights, and export."
              : "Create a workspace to curate images, prepare captions, train weights, and export."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void handleSubmit(e)}>
          <FieldGroup>
            <Field>
              <FieldLabel className="text-xs">Project Type</FieldLabel>
              <RadioGroup
                value={modality}
                aria-label="Project Type"
                onValueChange={(next) => {
                  if (next === "image" || next === "video") {
                    handleModalityChange(next);
                  }
                }}
                className="grid grid-cols-2 gap-2.5"
              >
                {PROJECT_MODALITY_ORDER.map((mod) => {
                  const theme = getModalityTheme(mod);
                  const Icon = theme.icon;
                  const isSelected = modality === mod;
                  return (
                    <label
                      key={mod}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-left transition has-focus-visible:ring-2 has-focus-visible:ring-ring",
                        isSelected
                          ? theme.selectorActiveClass
                          : "border-border bg-muted/20 hover:border-foreground/25 hover:bg-muted/40",
                      )}
                    >
                      <RadioGroupItem value={mod} className="sr-only" />
                      <Icon
                        className={cn(
                          "mt-0.5 size-4 shrink-0",
                          isSelected ? theme.iconClass : "text-muted-foreground",
                        )}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-semibold">{theme.label}</div>
                        <div className="text-[11px] leading-snug text-muted-foreground">
                          {theme.selectorDescription}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </RadioGroup>
            </Field>

            <DatasetMetadataFields
              idPrefix="new-dataset"
              modality={modality}
              nameLabel="Project Name"
              name={name}
              onNameChange={setName}
              onNameBlur={() => setNameTouched(true)}
              nameInvalid={nameInvalid}
              nameAutoFocus
              triggerWord={trigger}
              onTriggerWordChange={setTrigger}
              targetResolution={resolution}
              onTargetResolutionChange={setResolution}
              resolutionOptions={resolutionOptions}
              description={description}
              onDescriptionChange={setDescription}
              disabled={submitting}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={submitting}
                onClick={() => handleOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!canSubmit}>
                {submitting && <Spinner className="size-3.5" />}
                Create Project
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
