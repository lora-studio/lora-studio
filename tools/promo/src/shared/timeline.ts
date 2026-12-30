export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface CursorClickEvent {
  timeSec: number;
  x: number;
  y: number;
  kind: "move" | "down" | "up" | "click";
}

export type StillSceneId =
  | "projectsHub"
  | "datasetGallery"
  | "beforeAfterCompare"
  | "prepareBuckets"
  | "trainingMonitor";

export type ClipSceneId = "beforeAfterDrag" | "trainingLossLive";

export interface CapturedStill {
  id: StillSceneId;
  file: string;
  width: number;
  height: number;
  targets: Record<string, NormalizedBox>;
}

export interface CapturedClip {
  id: ClipSceneId;
  file: string;
  fallbackStill: string;
  durationSec: number;
  fps: number;
  targets: Record<string, NormalizedBox>;
  events: CursorClickEvent[];
}

export interface PromoTimeline {
  version: 1;
  capturedAt: string;
  viewport: {
    width: number;
    height: number;
    deviceScaleFactor: number;
  };
  theme: "dark";
  stills: Record<StillSceneId, CapturedStill>;
  clips: Record<ClipSceneId, CapturedClip>;
}

export function boxFromNormalized(
  x: number,
  y: number,
  width: number,
  height: number,
): NormalizedBox {
  return {
    x,
    y,
    width,
    height,
    centerX: x + width / 2,
    centerY: y + height / 2,
  };
}
