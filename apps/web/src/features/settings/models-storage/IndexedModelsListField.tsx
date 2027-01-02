import { Boxes, Check, Copy, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import type { IndexedModelInfo } from "@/lib/api";
import { formatFileSize } from "@/lib/format";
import { ARCH_LABELS, COMPONENT_LABELS, filterIndexedModels } from "./models-storage-helpers";

interface IndexedModelsListFieldProps {
  models: IndexedModelInfo[];
  totalModels: number;
  totalSizeBytes: number;
}

export function IndexedModelsListField({
  models,
  totalModels,
  totalSizeBytes,
}: IndexedModelsListFieldProps) {
  const [modelFilter, setModelFilter] = useState("");
  const { copiedKey: copiedModelId, copy } = useCopyToClipboard({
    resetMs: 1800,
    successMessage: "Model path copied",
    errorMessage: "Failed to copy model path",
  });

  const filteredModels = useMemo(
    () => filterIndexedModels(models, modelFilter),
    [modelFilter, models],
  );

  const handleCopyModelPath = (model: IndexedModelInfo) => {
    void copy(model.path, { key: model.id });
  };

  return (
    <Field>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FieldTitle className="flex items-center gap-1.5 text-xs">
            <Boxes className="size-3.5 text-muted-foreground" />
            Indexed Local Models
          </FieldTitle>
          <Badge variant="secondary" className="text-[10px] tabular-nums">
            {totalModels} · {formatFileSize(totalSizeBytes)}
          </Badge>
        </div>
        {totalModels > 4 && (
          <div className="relative w-44">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={modelFilter}
              onChange={(e) => setModelFilter(e.target.value)}
              placeholder="Filter models..."
              className="h-7 pl-7 text-xs md:text-xs"
            />
          </div>
        )}
      </div>
      <FieldDescription className="text-xs">
        Classified via fast <code>.safetensors</code> header reads, <code>model_index.json</code>,
        and <code>config.json</code> (sharded HF models are grouped automatically).
      </FieldDescription>

      {models.length > 0 && filteredModels.length === 0 ? (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-dashed bg-muted/15 px-3 py-2.5 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">
            No models match &ldquo;{modelFilter.trim()}&rdquo;.
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="shrink-0"
            onClick={() => setModelFilter("")}
          >
            Clear filter
          </Button>
        </div>
      ) : (
        filteredModels.length > 0 && (
          <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto pr-1">
            {filteredModels.map((model) => {
              const showComponent = model.component !== "vlm" || model.architecture !== "vlm";
              return (
                <div
                  key={model.id}
                  className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium" title={model.path}>
                      {model.hf_repo ?? model.filename}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {model.architecture !== "unknown" && (
                        <Badge variant="secondary" className="text-[10px]">
                          {ARCH_LABELS[model.architecture]}
                        </Badge>
                      )}
                      {showComponent && (
                        <Badge variant="outline" className="text-[10px]">
                          {COMPONENT_LABELS[model.component]}
                        </Badge>
                      )}
                      {model.format === "transformers" && (
                        <Badge variant="outline" className="text-[10px]">
                          HF Snapshot
                        </Badge>
                      )}
                      {model.precision !== "unknown" && (
                        <Badge variant="outline" className="text-[10px] uppercase">
                          {model.precision}
                        </Badge>
                      )}
                      <span className="text-[10px] tabular-nums text-muted-foreground">
                        {formatFileSize(model.size_bytes)}
                      </span>
                    </div>
                  </div>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="shrink-0"
                          aria-label={`Copy path for ${model.hf_repo ?? model.filename}`}
                          onClick={() => void handleCopyModelPath(model)}
                        />
                      }
                    >
                      {copiedModelId === model.id ? (
                        <Check className="size-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="size-3.5 text-muted-foreground" />
                      )}
                    </TooltipTrigger>
                    <TooltipContent>
                      {copiedModelId === model.id ? "Copied!" : "Copy local path"}
                    </TooltipContent>
                  </Tooltip>
                </div>
              );
            })}
          </div>
        )
      )}
    </Field>
  );
}
