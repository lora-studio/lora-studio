import { Eraser, KeyRound, Replace, Type, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { BatchPreviewSample, BatchUndoStatus } from "@/lib/api";
import { SEPARATOR_OPTIONS } from "./inspectorUtils";
import type { useInspectorBatchState } from "./useInspectorBatchState";

function BatchPreviewCard({
  title,
  samples,
  showBefore,
  onDismiss,
}: {
  title: string;
  samples: BatchPreviewSample[];
  showBefore?: boolean;
  onDismiss: () => void;
}) {
  return (
    <Card size="sm" className="bg-muted/30">
      <CardContent className="space-y-1.5 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <div className="font-medium text-foreground">{title}</div>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="Dismiss preview"
            onClick={onDismiss}
            className="size-5 shrink-0 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3" aria-hidden="true" />
          </Button>
        </div>
        {samples.slice(0, 3).map((s) => (
          <div key={s.item_id} className="space-y-0.5 border-t border-border/60 pt-1">
            <div className="truncate font-medium text-muted-foreground">{s.filename}</div>
            {showBefore && (
              <div className="line-clamp-2 text-rose-500/90 line-through">{s.before}</div>
            )}
            <div className="line-clamp-2 text-emerald-600 dark:text-emerald-400">{s.after}</div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

interface InspectorBatchTabProps {
  modality?: "image" | "video";
  selectedCount: number;
  totalItemsCount: number;
  defaultTriggerWord: string;
  undoStatus: BatchUndoStatus;
  onUndoBatch: () => Promise<void>;
  onBatchIncludeTrigger: (includeTrigger: boolean) => Promise<void>;
  onBatchTrigger: (
    action: "prepend" | "append" | "remove",
    triggerWord: string,
    separator: string,
  ) => Promise<void>;
  batch: ReturnType<typeof useInspectorBatchState>;
}

export function InspectorBatchTab({
  modality = "image",
  selectedCount,
  totalItemsCount,
  defaultTriggerWord,
  undoStatus,
  onUndoBatch,
  onBatchIncludeTrigger,
  onBatchTrigger,
  batch,
}: InspectorBatchTabProps) {
  const cleanDisabled =
    !batch.useDefaultBlacklist && batch.parsedCustomPhrases.length === 0 && !batch.deduplicateTags;
  const trimmedProjectTrigger = defaultTriggerWord.trim();
  const unitLabel = modality === "video" ? "clip(s)" : "image(s)";

  return (
    <FieldGroup className="gap-3">
      <div
        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
          selectedCount > 0
            ? "border-primary/35 bg-primary/8 text-foreground"
            : "border-border/60 bg-muted/25 text-muted-foreground"
        }`}
      >
        <div className="min-w-0 truncate">
          Scope:{" "}
          <span className="font-medium text-foreground tabular-nums">
            {selectedCount > 0
              ? `${selectedCount} selected`
              : `All ${totalItemsCount} ${unitLabel}`}
          </span>
        </div>
        {undoStatus.can_undo && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="shrink-0"
            onClick={() => void onUndoBatch()}
            title={`Undo ${undoStatus.label} (${undoStatus.affected_count} captions)`}
          >
            <Undo2 className="size-3" />
            Undo ({undoStatus.affected_count})
          </Button>
        )}
      </div>

      {trimmedProjectTrigger && (
        <section className="space-y-2.5 rounded-lg border border-border/60 bg-background/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold">
              <KeyRound className="size-3.5 text-primary" aria-hidden="true" />
              Project Trigger
            </h3>
            <code
              className="max-w-32 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium"
              title={trimmedProjectTrigger}
            >
              {trimmedProjectTrigger}
            </code>
          </div>
          <p className="text-[11px] leading-snug text-muted-foreground">
            Applied automatically on training &amp; export. Change the trigger word in Project
            Settings.
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => void onBatchIncludeTrigger(true)}
            >
              Enable Trigger
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => void onBatchIncludeTrigger(false)}
            >
              Disable Trigger
            </Button>
          </div>
        </section>
      )}

      <section className="space-y-2.5 rounded-lg border border-border/60 bg-background/60 p-3">
        <Field className="gap-2">
          <FieldLabel
            htmlFor="batch-trigger"
            className="flex items-center gap-1.5 text-xs font-semibold"
          >
            <Type className="size-3.5 text-primary" aria-hidden="true" />
            Caption Prefix / Suffix
          </FieldLabel>
          <Input
            id="batch-trigger"
            type="text"
            value={batch.batchTrigger}
            onChange={(e) => batch.setBatchTrigger(e.target.value)}
            placeholder="e.g. masterpiece, best quality"
            className="h-8 text-xs"
          />
          <Select
            value={batch.triggerSeparator}
            onValueChange={(v) => {
              if (v) batch.setTriggerSeparator(v);
            }}
          >
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue>
                Separator:{" "}
                {SEPARATOR_OPTIONS.find((s) => s.value === batch.triggerSeparator)?.label ??
                  batch.triggerSeparator}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SEPARATOR_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="grid grid-cols-3 gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!batch.batchTrigger.trim()}
              onClick={() =>
                void onBatchTrigger("prepend", batch.batchTrigger, batch.triggerSeparator)
              }
            >
              Prepend
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!batch.batchTrigger.trim()}
              onClick={() =>
                void onBatchTrigger("append", batch.batchTrigger, batch.triggerSeparator)
              }
            >
              Append
            </Button>
            <Button
              type="button"
              size="xs"
              variant="destructive"
              disabled={!batch.batchTrigger.trim()}
              onClick={() =>
                void onBatchTrigger("remove", batch.batchTrigger, batch.triggerSeparator)
              }
            >
              Remove
            </Button>
          </div>
        </Field>
      </section>

      <section className="space-y-2.5 rounded-lg border border-border/60 bg-background/60 p-3">
        <Field className="gap-2">
          <FieldLabel
            htmlFor="batch-find"
            className="flex items-center gap-1.5 text-xs font-semibold"
          >
            <Replace className="size-3.5 text-primary" aria-hidden="true" />
            Find &amp; Replace
          </FieldLabel>
          <Input
            id="batch-find"
            type="text"
            value={batch.findText}
            onChange={(e) => {
              batch.setFindText(e.target.value);
              batch.setReplacePreview(null);
            }}
            placeholder={
              batch.useRegex ? "Regex pattern, e.g. \\bblue eyes\\b" : "Find text or tag..."
            }
            className="h-8 font-mono text-xs"
          />
          <Input
            type="text"
            aria-label="Replace with"
            value={batch.replaceText}
            onChange={(e) => {
              batch.setReplaceText(e.target.value);
              batch.setReplacePreview(null);
            }}
            placeholder="Replace with (empty to strip)"
            className="h-8 text-xs"
          />
          <div className="flex flex-wrap gap-3 pt-0.5">
            <Field orientation="horizontal" className="w-auto items-center gap-1.5">
              <Checkbox
                id="batch-case-sensitive"
                checked={batch.caseSensitive}
                onCheckedChange={(checked) => {
                  batch.setCaseSensitive(checked === true);
                  batch.setReplacePreview(null);
                }}
              />
              <FieldLabel
                htmlFor="batch-case-sensitive"
                className="cursor-pointer text-xs font-normal text-muted-foreground"
              >
                Case sensitive
              </FieldLabel>
            </Field>
            <Field orientation="horizontal" className="w-auto items-center gap-1.5">
              <Checkbox
                id="batch-use-regex"
                checked={batch.useRegex}
                onCheckedChange={(checked) => {
                  batch.setUseRegex(checked === true);
                  batch.setReplacePreview(null);
                }}
              />
              <FieldLabel
                htmlFor="batch-use-regex"
                className="cursor-pointer text-xs font-normal text-muted-foreground"
              >
                Regex
              </FieldLabel>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!batch.findText}
              onClick={() => void batch.handlePreviewReplace()}
            >
              Preview
            </Button>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              disabled={!batch.findText}
              onClick={() => void batch.handleApplyReplace()}
            >
              Apply Replace
            </Button>
          </div>
          {batch.replacePreview && (
            <BatchPreviewCard
              title={`Matches ${batch.replacePreview.matched} caption(s)`}
              samples={batch.replacePreview.samples}
              showBefore
              onDismiss={() => batch.setReplacePreview(null)}
            />
          )}
        </Field>
      </section>

      <section className="space-y-2.5 rounded-lg border border-border/60 bg-background/60 p-3">
        <Field className="gap-2">
          <FieldLabel
            htmlFor="batch-blacklist"
            className="flex items-center gap-1.5 text-xs font-semibold"
          >
            <Eraser className="size-3.5 text-primary" aria-hidden="true" />
            Blacklist / Filler Stripper
          </FieldLabel>
          <Field orientation="horizontal" className="w-auto items-start gap-2">
            <Checkbox
              id="batch-default-blacklist"
              className="mt-0.5 shrink-0"
              checked={batch.useDefaultBlacklist}
              onCheckedChange={(c) => {
                batch.setUseDefaultBlacklist(c === true);
                batch.setCleanPreview(null);
              }}
            />
            <FieldLabel
              htmlFor="batch-default-blacklist"
              className="cursor-pointer text-xs leading-snug font-normal text-muted-foreground"
            >
              Strip VLM filler (&ldquo;In this image&rdquo;, &ldquo;cinematic lighting&rdquo;,
              &ldquo;8k&rdquo;...)
            </FieldLabel>
          </Field>
          <Field orientation="horizontal" className="w-auto items-start gap-2">
            <Checkbox
              id="batch-dedup-tags"
              className="mt-0.5 shrink-0"
              checked={batch.deduplicateTags}
              onCheckedChange={(c) => {
                batch.setDeduplicateTags(c === true);
                batch.setCleanPreview(null);
              }}
            />
            <FieldLabel
              htmlFor="batch-dedup-tags"
              className="cursor-pointer text-xs leading-snug font-normal text-muted-foreground"
            >
              Deduplicate repeated comma tags
            </FieldLabel>
          </Field>
          <Textarea
            id="batch-blacklist"
            rows={2}
            value={batch.customBlacklistText}
            onChange={(e) => {
              batch.setCustomBlacklistText(e.target.value);
              batch.setCleanPreview(null);
            }}
            placeholder="Extra phrases to strip (comma or newline separated), e.g. blue eyes, freckles"
            className="min-h-16 text-xs"
          />
          <FieldDescription className="text-[11px] leading-snug">
            Strips unwanted traits or VLM boilerplate while preserving clean punctuation.
          </FieldDescription>
          <div className="grid grid-cols-2 gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={cleanDisabled}
              onClick={() => void batch.handlePreviewClean()}
            >
              Preview
            </Button>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              disabled={cleanDisabled}
              onClick={() => void batch.handleApplyClean()}
            >
              Clean Captions
            </Button>
          </div>
          {batch.cleanPreview && (
            <BatchPreviewCard
              title={`Will clean ${batch.cleanPreview.matched} caption(s)`}
              samples={batch.cleanPreview.samples}
              onDismiss={() => batch.setCleanPreview(null)}
            />
          )}
        </Field>
      </section>
    </FieldGroup>
  );
}
