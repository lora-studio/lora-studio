import { Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import type { CacheCleanupTarget, CleanableCacheItem } from "@/lib/api";
import { formatFileSize } from "@/lib/format";

interface QuickCleanCardProps {
  items: CleanableCacheItem[];
  busy: boolean;
  onClean: (targets: CacheCleanupTarget[]) => Promise<void>;
}

export function QuickCleanCard({ items, busy, onClean }: QuickCleanCardProps) {
  const [selected, setSelected] = useState<Set<CacheCleanupTarget>>(
    () => new Set(items.filter((it) => it.bytes > 0 && !it.blocked_reason).map((it) => it.id)),
  );

  const eligibleIds = useMemo(
    () => new Set(items.filter((it) => it.bytes > 0 && !it.blocked_reason).map((it) => it.id)),
    [items],
  );

  const activeSelection = useMemo(
    () => items.filter((it) => selected.has(it.id) && eligibleIds.has(it.id)),
    [items, selected, eligibleIds],
  );

  const selectedBytes = useMemo(
    () => activeSelection.reduce((sum, it) => sum + it.bytes, 0),
    [activeSelection],
  );

  const toggleItem = (id: CacheCleanupTarget, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  return (
    <Field>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <FieldTitle className="flex items-center gap-1.5 text-xs">
            <Sparkles className="size-3.5 text-muted-foreground" />
            Quick Clean (Caches &amp; Orphans)
          </FieldTitle>
          <FieldDescription className="text-xs">
            Safe-to-remove temporary files, interrupted downloads, and unreferenced folders.
          </FieldDescription>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || activeSelection.length === 0}
          onClick={() => void onClean(activeSelection.map((it) => it.id))}
        >
          {busy && <Spinner className="size-3.5" />}
          {activeSelection.length > 0
            ? `Clean Selected (${formatFileSize(selectedBytes)})`
            : "Nothing Selected"}
        </Button>
      </div>

      <div className="mt-2 divide-y rounded-lg border bg-muted/15">
        {items.map((item) => {
          const disabled = busy || item.bytes <= 0 || Boolean(item.blocked_reason);
          const checked = eligibleIds.has(item.id) && selected.has(item.id);
          return (
            <label
              key={item.id}
              className="flex items-start justify-between gap-3 px-3 py-2.5 text-xs"
            >
              <div className="flex items-start gap-2.5">
                <Checkbox
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={(value) => toggleItem(item.id, value === true)}
                  className="mt-0.5"
                />
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                    <span>{item.label}</span>
                    {item.item_count > 0 && (
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                        {item.item_count}
                      </Badge>
                    )}
                    {item.blocked_reason && (
                      <Badge
                        variant="outline"
                        className="h-4 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
                      >
                        In use
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {item.blocked_reason ?? item.description}
                  </p>
                </div>
              </div>
              <span className="shrink-0 font-medium text-foreground tabular-nums">
                {item.bytes > 0 ? formatFileSize(item.bytes) : "0 B"}
              </span>
            </label>
          );
        })}
      </div>
    </Field>
  );
}
