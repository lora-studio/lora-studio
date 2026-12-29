import {
  composeEffectiveCaption,
  hasLeadingTriggerSegment,
  hasTriggerPlaceholder,
} from "@/features/dataset/shared/triggerCaptionUtils";
import type { GalleryDisplayMode } from "./galleryTypes";

interface GalleryItemFooterProps {
  filename: string;
  caption: string;
  triggerWord?: string;
  includeTrigger?: boolean;
  displayMode: GalleryDisplayMode;
  isSelected: boolean;
  isActive: boolean;
  isExcluded: boolean;
}

export function GalleryItemFooter({
  filename,
  caption,
  triggerWord = "",
  includeTrigger = true,
  displayMode,
  isSelected,
  isActive,
  isExcluded,
}: GalleryItemFooterProps) {
  if (displayMode === "media") return null;

  const trimmedTrigger = triggerWord.trim();
  const effectiveCaption = caption
    ? composeEffectiveCaption(caption, trimmedTrigger, includeTrigger)
    : "";
  const showPrefix =
    Boolean(caption) &&
    Boolean(trimmedTrigger) &&
    includeTrigger &&
    !hasTriggerPlaceholder(caption) &&
    !hasLeadingTriggerSegment(caption, trimmedTrigger);

  return (
    <div className="px-0.5 pt-1.5 select-none">
      <div
        className={`truncate text-[12px] leading-tight font-medium ${
          isExcluded
            ? "text-muted-foreground/60 line-through"
            : isActive || isSelected
              ? "text-foreground"
              : "text-foreground/85"
        }`}
        title={filename}
      >
        {filename}
      </div>
      {displayMode === "caption" && (
        <p
          className={`mt-0.5 truncate text-[11px] leading-snug ${
            caption ? "text-muted-foreground/85" : "text-muted-foreground/45 italic"
          }`}
          title={effectiveCaption || undefined}
        >
          {caption ? (
            hasTriggerPlaceholder(caption) ? (
              effectiveCaption
            ) : (
              <>
                {showPrefix && (
                  <span className="font-medium text-primary/80">{trimmedTrigger}, </span>
                )}
                {caption}
              </>
            )
          ) : (
            "No caption yet"
          )}
        </p>
      )}
    </div>
  );
}
