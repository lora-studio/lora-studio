import { ArrowLeftRight, Check, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import type { CompareSource } from "@/features/dataset/compare/ImageCompareCanvas";

interface PhotoVariantCompareBarProps {
  sourceOptions: readonly CompareSource[];
  leftSource: CompareSource;
  rightSource: CompareSource;
  activeVariantId: string | null;
  busyVariantId: string | null;
  onSelectLeft: (id: string) => void;
  onSelectRight: (id: string) => void;
  onSwap: () => void;
  onActivateVariant: (variantId: string) => void;
  onActivateOriginal: () => void;
}

/**
 * Compact source-switcher and quick-activate controls shown in Photo Detail compare mode
 * when an item has persisted upscale variants.
 */
export function PhotoVariantCompareBar({
  sourceOptions,
  leftSource,
  rightSource,
  activeVariantId,
  busyVariantId,
  onSelectLeft,
  onSelectRight,
  onSwap,
  onActivateVariant,
  onActivateOriginal,
}: PhotoVariantCompareBarProps) {
  const isRightOriginal = rightSource.id === "original";
  const isRightActive = isRightOriginal
    ? activeVariantId === null
    : rightSource.id === activeVariantId;
  const isBusy = busyVariantId !== null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Select value={leftSource.id} onValueChange={(val) => val && onSelectLeft(val)}>
        <SelectTrigger size="sm" className="min-w-36 text-[11px] data-[size=sm]:h-7">
          <SelectValue>{leftSource.label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {sourceOptions.map((src) => (
            <SelectItem key={src.id} value={src.id}>
              {src.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label="Swap left and right images"
        onClick={onSwap}
      >
        <ArrowLeftRight className="size-3" />
      </Button>

      <Select value={rightSource.id} onValueChange={(val) => val && onSelectRight(val)}>
        <SelectTrigger size="sm" className="min-w-36 text-[11px] data-[size=sm]:h-7">
          <SelectValue>{rightSource.label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {sourceOptions.map((src) => (
            <SelectItem key={src.id} value={src.id}>
              {src.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {!isRightActive &&
        (isRightOriginal ? (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={isBusy}
            onClick={onActivateOriginal}
            className="h-7 text-[11px]"
          >
            {busyVariantId === "original" ? (
              <Spinner className="size-3" />
            ) : (
              <Undo2 className="size-3" />
            )}
            Use Original
          </Button>
        ) : (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={isBusy}
            onClick={() => onActivateVariant(rightSource.id)}
            className="h-7 text-[11px]"
          >
            {busyVariantId === rightSource.id ? (
              <Spinner className="size-3" />
            ) : (
              <Check className="size-3" />
            )}
            Use as Active
          </Button>
        ))}
    </div>
  );
}
