import { type CalculateMetadataFunction, Composition, staticFile } from "remotion";
import { FALLBACK_TIMELINE } from "../shared/fallback-timeline";
import type { PromoTimeline } from "../shared/timeline";
import {
  LoraStudioPromo,
  type LoraStudioPromoProps,
} from "./compositions/LoraStudioPromo";
import { FORMAT_LAYOUTS, PROMO_FPS, TOTAL_PROMO_FRAMES } from "./theme";

async function loadTimelineOrFallback(): Promise<{
  timeline: PromoTimeline;
  hasClips: boolean;
}> {
  try {
    const res = await fetch(staticFile("captured/timeline.json"));
    if (!res.ok) return { timeline: FALLBACK_TIMELINE, hasClips: false };
    const data = (await res.json()) as PromoTimeline;
    const clipCheck = await fetch(staticFile(data.clips.beforeAfterDrag.file), {
      method: "HEAD",
    }).catch(() => null);
    return {
      timeline: data,
      hasClips: Boolean(clipCheck && clipCheck.ok),
    };
  } catch {
    return { timeline: FALLBACK_TIMELINE, hasClips: false };
  }
}

const calculatePromoMetadata: CalculateMetadataFunction<LoraStudioPromoProps> = async ({
  props,
}) => {
  const { timeline, hasClips } = await loadTimelineOrFallback();
  return {
    props: {
      ...props,
      timeline,
      useLiveClips: hasClips,
    },
  };
};

export function RemotionRoot() {
  return (
    <>
      <Composition
        id="PromoLandscape"
        component={LoraStudioPromo}
        durationInFrames={TOTAL_PROMO_FRAMES}
        fps={PROMO_FPS}
        width={FORMAT_LAYOUTS.landscape.width}
        height={FORMAT_LAYOUTS.landscape.height}
        defaultProps={{
          format: "landscape",
          timeline: FALLBACK_TIMELINE,
          useLiveClips: true,
        }}
        calculateMetadata={calculatePromoMetadata}
      />
      <Composition
        id="PromoPortrait"
        component={LoraStudioPromo}
        durationInFrames={TOTAL_PROMO_FRAMES}
        fps={PROMO_FPS}
        width={FORMAT_LAYOUTS.portrait.width}
        height={FORMAT_LAYOUTS.portrait.height}
        defaultProps={{
          format: "portrait",
          timeline: FALLBACK_TIMELINE,
          useLiveClips: true,
        }}
        calculateMetadata={calculatePromoMetadata}
      />
      <Composition
        id="PromoSquare"
        component={LoraStudioPromo}
        durationInFrames={TOTAL_PROMO_FRAMES}
        fps={PROMO_FPS}
        width={FORMAT_LAYOUTS.square.width}
        height={FORMAT_LAYOUTS.square.height}
        defaultProps={{
          format: "square",
          timeline: FALLBACK_TIMELINE,
          useLiveClips: true,
        }}
        calculateMetadata={calculatePromoMetadata}
      />
    </>
  );
}
