import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { useRetainedValue } from "@/hooks/useRetainedValue";
import type { DatasetItem } from "@/lib/api";
import { splitItemFilename, validateItemStemClient } from "./itemFilenameUtils";

interface RenameItemDialogProps {
  item: DatasetItem | null;
  onOpenChange: (open: boolean) => void;
  onRename: (itemId: string, nextFilename: string) => Promise<boolean>;
}

export function RenameItemDialog({ item, onOpenChange, onRename }: RenameItemDialogProps) {
  const displayItem = useRetainedValue(item);
  const { stem, ext } = splitItemFilename(displayItem?.filename ?? "");
  const [draftStem, setDraftStem] = useState(stem);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [prevItemId, setPrevItemId] = useState<string | null>(item?.id ?? null);
  const currentId = item?.id ?? null;
  if (currentId !== prevItemId) {
    setPrevItemId(currentId);
    if (item) {
      setDraftStem(splitItemFilename(item.filename).stem);
    }
  }

  useEffect(() => {
    if (!item) return;
    const raf = requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.select();
    });
    return () => cancelAnimationFrame(raf);
  }, [item]);

  const validationError = item ? validateItemStemClient(draftStem, ext) : null;
  const isVideo = displayItem?.media_type === "video";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || saving || validationError) return;
    const nextStem = draftStem.trim();
    const currentStem = splitItemFilename(item.filename).stem;
    if (nextStem === currentStem) {
      onOpenChange(false);
      return;
    }
    setSaving(true);
    try {
      const ok = await onRename(item.id, `${nextStem}${ext}`);
      if (ok) {
        onOpenChange(false);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isVideo ? "Rename clip" : "Rename photo"}</DialogTitle>
          <DialogDescription>
            Updates the display name and exported filename without touching the original file on
            disk.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <Field data-invalid={Boolean(validationError)}>
            <FieldLabel htmlFor="rename-item-stem">Filename</FieldLabel>
            <InputGroup>
              <InputGroupInput
                ref={inputRef}
                id="rename-item-stem"
                value={draftStem}
                disabled={saving}
                aria-invalid={Boolean(validationError)}
                onChange={(e) => setDraftStem(e.target.value)}
                placeholder="Enter filename"
              />
              {ext && (
                <InputGroupAddon align="inline-end" className="font-mono text-xs">
                  {ext}
                </InputGroupAddon>
              )}
            </InputGroup>
            {validationError && <FieldError>{validationError}</FieldError>}
          </Field>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving || Boolean(validationError)}>
              {saving && <Spinner className="size-3.5" />}
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
