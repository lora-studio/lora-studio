import { EyeOff, Sparkles, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { type DuplicateGroup, resolveApiUrl } from "@/lib/api";
import { formatFileSize } from "@/lib/format";

interface DuplicateClusterCardProps {
  group: DuplicateGroup;
  index: number;
  applying: boolean;
  applyingKey: string | null;
  onExcludeGroup: (group: DuplicateGroup) => void;
  onDeleteGroup: (group: DuplicateGroup) => void;
}

export function DuplicateClusterCard({
  group,
  index,
  applying,
  applyingKey,
  onExcludeGroup,
  onDeleteGroup,
}: DuplicateClusterCardProps) {
  const extrasActive = group.items.filter(
    (it) => it.item_id !== group.recommended_keep_id && it.status !== "excluded",
  ).length;
  const excludeKey = `exclude:${group.group_id}`;
  const deleteKey = `delete:${group.group_id}`;
  const isExcluding = applyingKey === excludeKey;
  const isDeleting = applyingKey === deleteKey;
  const noun = extrasActive === 1 ? "" : "s";

  return (
    <Card size="sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <CardTitle className="text-xs">
            Cluster #{index + 1} · {group.items.length} photos
          </CardTitle>
          <Badge
            variant={group.match_type === "exact" ? "destructive" : "secondary"}
            className="h-4.5 px-1.5 text-[10px]"
          >
            {group.match_type === "exact" ? "Exact Match" : "Near Duplicate"}
          </Badge>
        </div>
        {extrasActive > 0 ? (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <span className="hidden text-[11px] text-muted-foreground sm:inline">Keep best:</span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={applying}
              aria-label={`Exclude ${extrasActive} duplicate${noun} in cluster ${index + 1} (keep best)`}
              onClick={() => onExcludeGroup(group)}
            >
              {isExcluding ? <Spinner className="size-3" /> : <EyeOff className="size-3" />}
              Exclude {extrasActive}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="destructive"
              disabled={applying}
              aria-label={`Delete ${extrasActive} duplicate${noun} in cluster ${index + 1} (keep best)`}
              onClick={() => onDeleteGroup(group)}
            >
              {isDeleting ? <Spinner className="size-3" /> : <Trash2 className="size-3" />}
              Delete {extrasActive}
            </Button>
          </div>
        ) : (
          <Button type="button" size="xs" variant="outline" className="shrink-0" disabled>
            <EyeOff className="size-3" />
            Resolved
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
        {group.items.map((entry) => {
          const isKeep = entry.item_id === group.recommended_keep_id;
          const isExcluded = entry.status === "excluded";
          return (
            <div
              key={entry.item_id}
              className={`min-w-0 overflow-hidden rounded-lg border text-xs transition ${
                isKeep
                  ? "border-emerald-500/60 bg-emerald-500/5"
                  : isExcluded
                    ? "border-border/50 opacity-50"
                    : "border-border"
              }`}
            >
              <div className="relative aspect-square bg-muted">
                <img
                  src={resolveApiUrl(entry.thumb_url)}
                  alt={entry.filename}
                  className="size-full object-cover"
                />
                <div className="absolute top-1.5 left-1.5 flex gap-1">
                  {isKeep ? (
                    <Badge className="h-4.5 border-0 bg-emerald-500 px-1.5 text-[10px] text-zinc-950">
                      <Sparkles className="size-2.5" />
                      Best
                    </Badge>
                  ) : isExcluded ? (
                    <Badge className="h-4.5 border-0 bg-zinc-900/90 px-1.5 text-[10px] text-zinc-300">
                      Excluded
                    </Badge>
                  ) : (
                    <Badge className="h-4.5 border-0 bg-amber-500/90 px-1.5 text-[10px] text-zinc-950">
                      {entry.is_exact ? "Exact" : `Δ${entry.distance}`}
                    </Badge>
                  )}
                </div>
              </div>
              <div className="space-y-0.5 p-2">
                <div className="truncate text-[11px] font-medium" title={entry.filename}>
                  {entry.filename}
                </div>
                <div className="flex items-center justify-between text-[10px] tabular-nums text-muted-foreground">
                  <span>
                    {entry.width}×{entry.height}
                  </span>
                  <span>{formatFileSize(entry.file_size)}</span>
                </div>
                {entry.blur_score !== null && entry.blur_score !== undefined && (
                  <div className="text-[10px] tabular-nums text-muted-foreground">
                    Sharpness: {Math.round(entry.blur_score)}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
