import { cn } from "cn";
import { Check, Pencil, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { splitItemFilename, validateItemStemClient } from "./itemFilenameUtils";

interface InlineItemFilenameProps {
  filename: string;
  onRename: (nextFilename: string) => Promise<boolean>;
  className?: string;
  textClassName?: string;
  inputClassName?: string;
}

export function InlineItemFilename({
  filename,
  onRename,
  className,
  textClassName,
  inputClassName,
}: InlineItemFilenameProps) {
  const { stem, ext } = splitItemFilename(filename);
  const [editing, setEditing] = useState(false);
  const [draftStem, setDraftStem] = useState(stem);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [prevFilename, setPrevFilename] = useState(filename);
  if (filename !== prevFilename) {
    setPrevFilename(filename);
    if (!editing) {
      setDraftStem(splitItemFilename(filename).stem);
    }
  }

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [editing]);

  const trimmedDraft = draftStem.trim();
  const validationError = editing ? validateItemStemClient(draftStem, ext) : null;

  const startEdit = () => {
    setDraftStem(stem);
    setEditing(true);
  };

  const cancelEdit = () => {
    setDraftStem(stem);
    setEditing(false);
  };

  const submitEdit = async () => {
    if (saving) return;
    if (validationError) return;
    if (trimmedDraft === stem) {
      setEditing(false);
      return;
    }
    const nextFilename = `${trimmedDraft}${ext}`;
    setSaving(true);
    try {
      const ok = await onRename(nextFilename);
      if (ok) {
        setEditing(false);
      }
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className={cn("min-w-0 space-y-1", className)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitEdit();
          }}
          className="flex min-w-0 items-center gap-1"
        >
          <div className="flex min-w-0 flex-1 items-center rounded-md border border-input bg-background px-1.5 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
            <Input
              ref={inputRef}
              type="text"
              value={draftStem}
              disabled={saving}
              aria-label="Rename item"
              aria-invalid={Boolean(validationError)}
              onChange={(e) => setDraftStem(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  cancelEdit();
                }
              }}
              className={cn(
                "h-6 min-w-16 flex-1 border-0 bg-transparent px-0 py-0 text-xs shadow-none focus-visible:ring-0 md:text-xs dark:bg-transparent",
                inputClassName,
              )}
            />
            {ext && (
              <span className="shrink-0 pl-0.5 text-[11px] font-normal text-muted-foreground select-none">
                {ext}
              </span>
            )}
          </div>
          <Button
            type="submit"
            size="icon-xs"
            variant="secondary"
            aria-label="Save name"
            disabled={saving || Boolean(validationError)}
            onMouseDown={(e) => e.preventDefault()}
          >
            {saving ? <Spinner className="size-3" /> : <Check className="size-3" />}
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="Cancel rename"
            disabled={saving}
            onMouseDown={(e) => e.preventDefault()}
            onClick={cancelEdit}
          >
            <X className="size-3" />
          </Button>
        </form>
        {validationError && (
          <p className="truncate text-[10px] text-destructive" role="alert" title={validationError}>
            {validationError}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={cn("group/rename flex min-w-0 items-center gap-1", className)}>
      <span
        onDoubleClick={startEdit}
        title={`${filename} (double-click to rename)`}
        className={cn("min-w-0 truncate font-semibold", textClassName)}
      >
        {filename}
      </span>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="Rename item"
              onClick={startEdit}
              className="size-5 shrink-0 text-muted-foreground opacity-60 transition-opacity hover:text-foreground group-hover/rename:opacity-100 focus-visible:opacity-100"
            />
          }
        >
          <Pencil className="size-3" aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>Rename</TooltipContent>
      </Tooltip>
    </div>
  );
}
