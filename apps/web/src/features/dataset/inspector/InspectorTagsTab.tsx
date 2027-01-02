import { Copy, Eraser, Filter, Search, Tag, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { TagFrequency, TagFrequencyMode } from "@/lib/api";
import { filterTags } from "./inspectorUtils";

interface InspectorTagsTabProps {
  tags: TagFrequency[];
  tagMode: TagFrequencyMode;
  onTagModeChange: (mode: TagFrequencyMode) => void;
  activeTagFilter: string | null;
  onToggleTagFilter: (tag: string | null) => void;
  onSendTagToReplace: (tag: string) => void;
  onRemoveTagEverywhere: (tag: string) => Promise<boolean | void>;
}

export function InspectorTagsTab({
  tags,
  tagMode,
  onTagModeChange,
  activeTagFilter,
  onToggleTagFilter,
  onSendTagToReplace,
  onRemoveTagEverywhere,
}: InspectorTagsTabProps) {
  const [tagSearch, setTagSearch] = useState("");
  const filteredTags = useMemo(() => filterTags(tags, tagSearch), [tags, tagSearch]);
  const hasSearch = tagSearch.trim().length > 0;

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <ToggleGroup
          variant="outline"
          size="sm"
          spacing={0}
          aria-label="Tag frequency mode"
          value={[tagMode]}
          onValueChange={(vals) => {
            const next = vals[0] as TagFrequencyMode | undefined;
            if (next) onTagModeChange(next);
          }}
          className="grid w-full grid-cols-3"
        >
          <ToggleGroupItem value="tags" className="h-7 px-1.5 text-[11px] whitespace-nowrap">
            Tags
          </ToggleGroupItem>
          <ToggleGroupItem value="bigrams" className="h-7 px-1.5 text-[11px] whitespace-nowrap">
            Phrases
          </ToggleGroupItem>
          <ToggleGroupItem value="words" className="h-7 px-1.5 text-[11px] whitespace-nowrap">
            Words
          </ToggleGroupItem>
        </ToggleGroup>

        <InputGroup className="h-8 w-full">
          <InputGroupAddon align="inline-start">
            <Search className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={tagSearch}
            onChange={(e) => setTagSearch(e.target.value)}
            placeholder="Search frequency list..."
            aria-label="Search tags"
            className="h-8 text-xs"
          />
          {hasSearch && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear tag search"
                onClick={() => setTagSearch("")}
              >
                <X className="size-3" />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>

        {activeTagFilter && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-[11px]">
            <div className="flex min-w-0 items-center gap-1.5 text-sky-700 dark:text-sky-300">
              <Filter className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate" title={activeTagFilter}>
                Filtering: <strong className="font-semibold">{activeTagFilter}</strong>
              </span>
            </div>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="Clear active tag filter"
              onClick={() => onToggleTagFilter(null)}
              className="size-5 shrink-0 text-sky-700 hover:bg-sky-500/20 hover:text-sky-800 dark:text-sky-300 dark:hover:text-sky-200"
            >
              <X className="size-3" />
            </Button>
          </div>
        )}

        <p className="text-[11px] leading-snug text-muted-foreground">
          Click to filter gallery · Right-click to remove or replace everywhere.
        </p>
      </div>

      {filteredTags.length === 0 ? (
        <Empty className="rounded-lg border border-dashed border-border/70 px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">{hasSearch ? <Search /> : <Tag />}</EmptyMedia>
            <EmptyDescription className="text-xs">
              {tags.length === 0 ? "No tags indexed yet." : "No matching terms found."}
            </EmptyDescription>
          </EmptyHeader>
          {hasSearch && (
            <EmptyContent>
              <Button type="button" size="xs" variant="outline" onClick={() => setTagSearch("")}>
                Clear search
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {filteredTags.map((entry) => {
            const active = activeTagFilter === entry.tag;
            return (
              <ContextMenu key={entry.tag}>
                <ContextMenuTrigger
                  render={
                    <Badge
                      variant={active ? "default" : "outline"}
                      render={
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => onToggleTagFilter(active ? null : entry.tag)}
                        />
                      }
                      className={`h-6 cursor-pointer gap-1.5 px-2 text-xs ${
                        active
                          ? "border-sky-500 bg-sky-500/20 text-sky-700 dark:text-sky-300"
                          : "hover:bg-muted"
                      }`}
                    />
                  }
                >
                  <Tag className="size-2.5 shrink-0 opacity-60" aria-hidden="true" />
                  <span className="max-w-36 truncate" title={entry.tag}>
                    {entry.tag}
                  </span>
                  <span className="shrink-0 tabular-nums text-[10px] opacity-75">
                    {entry.count} ({Math.round(entry.percentage)}%)
                  </span>
                </ContextMenuTrigger>
                <ContextMenuContent className="w-52">
                  <ContextMenuItem onClick={() => onToggleTagFilter(active ? null : entry.tag)}>
                    {active ? <X /> : <Filter />}
                    {active ? "Clear Filter" : "Filter Gallery by Term"}
                  </ContextMenuItem>
                  <ContextMenuItem onClick={() => onSendTagToReplace(entry.tag)}>
                    <Eraser />
                    Find &amp; Replace Term...
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={() => {
                      void navigator.clipboard.writeText(entry.tag);
                      toast.success(`Copied "${entry.tag}"`);
                    }}
                  >
                    <Copy />
                    Copy Term
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    variant="destructive"
                    onClick={() => void onRemoveTagEverywhere(entry.tag)}
                  >
                    <Trash2 />
                    Remove from All Captions
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
        </div>
      )}
    </div>
  );
}
