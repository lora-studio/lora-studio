import { Copy, RotateCcw, Save } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { countWords } from "@/features/dataset/photo-detail/photoCaptionUtils";
import {
  hasTriggerPlaceholder,
  TRIGGER_PLACEHOLDER,
} from "@/features/dataset/shared/triggerCaptionUtils";
import type { DatasetItem } from "@/lib/api";

interface InspectorCaptionEditorProps {
  item: DatasetItem;
  triggerWord: string;
  draftValue?: string;
  onDraftChange?: (nextCaption: string) => void;
  onRevertDraft?: () => void;
  onSaveCaption: (itemId: string, caption: string) => Promise<boolean | void>;
  onToggleIncludeTrigger: (itemId: string, includeTrigger: boolean) => Promise<void>;
}

export function InspectorCaptionEditor({
  item,
  triggerWord,
  draftValue,
  onDraftChange,
  onRevertDraft,
  onSaveCaption,
  onToggleIncludeTrigger,
}: InspectorCaptionEditorProps) {
  const [saving, setSaving] = useState(false);

  const captionDraft = draftValue ?? item.caption;
  const includeTrigger = item.include_trigger ?? true;
  const trimmedTrigger = triggerWord.trim();
  const isDirty = captionDraft !== item.caption;
  const wordCount = countWords(captionDraft);
  const hasContent = captionDraft.trim().length > 0;

  const handleSave = async () => {
    if (!isDirty || saving) return;
    setSaving(true);
    try {
      const saved = await onSaveCaption(item.id, captionDraft);
      if (saved !== false) {
        onRevertDraft?.();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = () => {
    if (!hasContent) return;
    void navigator.clipboard
      .writeText(captionDraft)
      .then(() => toast.success("Caption copied"))
      .catch(() => toast.error("Failed to copy caption"));
  };

  return (
    <Field className="gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <FieldLabel htmlFor="item-caption" className="text-xs font-semibold">
            Caption
          </FieldLabel>
          {isDirty && (
            <Badge
              variant="outline"
              className="h-4 border-amber-500/50 bg-amber-500/10 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
            >
              Unsaved
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-[10px] tabular-nums text-muted-foreground">
          <span>
            {wordCount}w · {captionDraft.length}c
          </span>
          {hasContent && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Copy caption"
                    onClick={handleCopy}
                    className="size-5 text-muted-foreground hover:text-foreground"
                  />
                }
              >
                <Copy className="size-3" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>Copy caption</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {trimmedTrigger && (
        <div className="space-y-1 rounded-lg border border-border/60 bg-muted/25 px-2.5 py-2 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 text-muted-foreground">Trigger</span>
              <code
                className={`truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                  includeTrigger ? "text-foreground" : "text-muted-foreground line-through"
                }`}
                title={trimmedTrigger}
              >
                {trimmedTrigger}
              </code>
            </div>
            <Switch
              checked={includeTrigger}
              onCheckedChange={(checked) => void onToggleIncludeTrigger(item.id, checked === true)}
              aria-label="Include project trigger word"
            />
          </div>
          {includeTrigger && hasTriggerPlaceholder(captionDraft) && (
            <div className="text-[10px] text-muted-foreground">
              Inline {TRIGGER_PLACEHOLDER} placeholder active
            </div>
          )}
        </div>
      )}

      <Textarea
        id="item-caption"
        rows={6}
        value={captionDraft}
        onChange={(e) => onDraftChange?.(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            void handleSave();
          }
        }}
        placeholder="studio portrait, natural light..."
        className="min-h-28 text-xs leading-relaxed"
      />

      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          className="flex-1"
          onClick={() => void handleSave()}
          disabled={saving || !isDirty}
        >
          {saving ? <Spinner className="size-3.5" /> : <Save className="size-3.5" />}
          {saving ? "Saving..." : "Save Caption"}
        </Button>
        {isDirty && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={saving}
            onClick={() => onRevertDraft?.()}
            title="Revert unsaved caption changes"
          >
            <RotateCcw className="size-3.5" />
            Revert
          </Button>
        )}
      </div>
    </Field>
  );
}
