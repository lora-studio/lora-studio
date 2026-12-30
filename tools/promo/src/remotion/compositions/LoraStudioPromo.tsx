import type { ReactNode } from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { FALLBACK_TIMELINE } from "../../shared/fallback-timeline";
import { boxFromNormalized, type PromoTimeline } from "../../shared/timeline";
import { AnimatedCursor } from "../components/AnimatedCursor";
import { CameraRig } from "../components/CameraRig";
import { DeviceWindow } from "../components/DeviceWindow";
import { IntroCard, OutroCard } from "../components/IntroOutroCards";
import { SceneCaption } from "../components/SceneCaption";
import { StudioBackdrop } from "../components/StudioBackdrop";
import { FORMAT_LAYOUTS, type PromoFormat, SCENE_DURATIONS_FRAMES } from "../theme";

export interface LoraStudioPromoProps {
  [key: string]: unknown;
  format: PromoFormat;
  timeline: PromoTimeline;
  useLiveClips?: boolean;
}

const FULL_FRAME = boxFromNormalized(0, 0, 1, 1);

function SceneFade({ duration, children }: { duration: number; children: ReactNode }) {
  const frame = useCurrentFrame();
  const opacity = interpolate(
    frame,
    [0, 10, duration - 10, duration],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  return <AbsoluteFill style={{ opacity }}>{children}</AbsoluteFill>;
}

export function LoraStudioPromo({
  format,
  timeline,
  useLiveClips = true,
}: LoraStudioPromoProps) {
  const layout = FORMAT_LAYOUTS[format];
  const d = SCENE_DURATIONS_FRAMES;

  const tProjects = timeline.stills.projectsHub ?? FALLBACK_TIMELINE.stills.projectsHub;
  const tGallery = timeline.stills.datasetGallery ?? FALLBACK_TIMELINE.stills.datasetGallery;
  const tCompare =
    timeline.stills.beforeAfterCompare ?? FALLBACK_TIMELINE.stills.beforeAfterCompare;
  const tPrepare = timeline.stills.prepareBuckets ?? FALLBACK_TIMELINE.stills.prepareBuckets;
  const tMonitor = timeline.stills.trainingMonitor ?? FALLBACK_TIMELINE.stills.trainingMonitor;
  const cCompare = timeline.clips.beforeAfterDrag ?? FALLBACK_TIMELINE.clips.beforeAfterDrag;
  const cTraining = timeline.clips.trainingLossLive ?? FALLBACK_TIMELINE.clips.trainingLossLive;

  const heroCard = tProjects.targets.heroCard ?? FULL_FRAME;
  const selectedCard = tGallery.targets.selectedCard ?? FULL_FRAME;
  const inspectorPanel = tGallery.targets.inspectorPanel ?? FULL_FRAME;
  const compareStage = cCompare.targets.compareStage ?? tCompare.targets.compareStage ?? FULL_FRAME;
  const bucketCharts = tPrepare.targets.bucketCharts ?? FULL_FRAME;
  const lossChart = cTraining.targets.lossChart ?? tMonitor.targets.lossChart ?? FULL_FRAME;

  let cursor = 0;
  const startIntro = cursor;
  cursor += d.intro;
  const startProjects = cursor;
  cursor += d.projectsHub;
  const startGallery = cursor;
  cursor += d.datasetGallery;
  const startBeforeAfter = cursor;
  cursor += d.beforeAfter;
  const startPrepare = cursor;
  cursor += d.prepareBuckets;
  const startTraining = cursor;
  cursor += d.trainingLive;
  const startOutro = cursor;

  return (
    <AbsoluteFill>
      <StudioBackdrop />

      {/* 0. Intro (1.2s) */}
      <Sequence from={startIntro} durationInFrames={d.intro}>
        <IntroCard format={format} />
      </Sequence>

      {/* 1. Projects Hub */}
      <Sequence from={startProjects} durationInFrames={d.projectsHub}>
        <SceneFade duration={d.projectsHub}>
          <SceneCaption
            index="01"
            label="Projects workspace"
            top={layout.captionTop}
            fontSize={layout.captionFontSize}
          />
          <DeviceWindow
            width={layout.windowWidth}
            height={layout.windowHeight}
            top={layout.windowTop}
          >
            <CameraRig
              maxZoom={layout.maxZoom}
              keyframes={[
                { frame: 0, target: FULL_FRAME, zoom: 1.0 },
                { frame: 38, target: heroCard, zoom: 1.22 },
                { frame: 118, target: FULL_FRAME, zoom: 1.0 },
              ]}
            >
              <Img
                src={staticFile(tProjects.file)}
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
              />
              <AnimatedCursor
                stops={[
                  { frame: 16, x: 0.62, y: 0.72 },
                  { frame: 72, x: heroCard.centerX, y: heroCard.centerY },
                  { frame: 96, x: heroCard.centerX, y: heroCard.centerY, click: true },
                ]}
              />
            </CameraRig>
          </DeviceWindow>
        </SceneFade>
      </Sequence>

      {/* 2. Dataset Studio Gallery + Inspector */}
      <Sequence from={startGallery} durationInFrames={d.datasetGallery}>
        <SceneFade duration={d.datasetGallery}>
          <SceneCaption
            index="02"
            label="Curate & caption"
            top={layout.captionTop}
            fontSize={layout.captionFontSize}
          />
          <DeviceWindow
            width={layout.windowWidth}
            height={layout.windowHeight}
            top={layout.windowTop}
          >
            <CameraRig
              maxZoom={layout.maxZoom}
              keyframes={[
                { frame: 0, target: FULL_FRAME, zoom: 1.0 },
                { frame: 42, target: inspectorPanel, zoom: 1.26 },
                { frame: 146, target: FULL_FRAME, zoom: 1.0 },
              ]}
            >
              <Img
                src={staticFile(tGallery.file)}
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
              />
              <AnimatedCursor
                stops={[
                  { frame: 14, x: 0.36, y: 0.54 },
                  { frame: 36, x: selectedCard.centerX, y: selectedCard.centerY, click: true },
                  { frame: 92, x: inspectorPanel.centerX, y: 0.42 },
                ]}
              />
            </CameraRig>
          </DeviceWindow>
        </SceneFade>
      </Sequence>

      {/* 3. Before / After Interactive Comparison */}
      <Sequence from={startBeforeAfter} durationInFrames={d.beforeAfter}>
        <SceneFade duration={d.beforeAfter}>
          <SceneCaption
            index="03"
            label="Before & after compare"
            top={layout.captionTop}
            fontSize={layout.captionFontSize}
          />
          <DeviceWindow
            width={layout.windowWidth}
            height={layout.windowHeight}
            top={layout.windowTop}
          >
            <CameraRig
              maxZoom={layout.maxZoom}
              keyframes={[
                { frame: 0, target: FULL_FRAME, zoom: 1.0 },
                { frame: 34, target: compareStage, zoom: 1.2 },
                { frame: 205, target: FULL_FRAME, zoom: 1.0 },
              ]}
            >
              {useLiveClips ? (
                <OffthreadVideo
                  src={staticFile(cCompare.file)}
                  muted
                  style={{ width: "100%", height: "100%", objectFit: "contain" }}
                />
              ) : (
                <Img
                  src={staticFile(tCompare.file)}
                  style={{ width: "100%", height: "100%", objectFit: "contain" }}
                />
              )}
            </CameraRig>
          </DeviceWindow>
        </SceneFade>
      </Sequence>

      {/* 4. Prepare & Bucket Health */}
      <Sequence from={startPrepare} durationInFrames={d.prepareBuckets}>
        <SceneFade duration={d.prepareBuckets}>
          <SceneCaption
            index="04"
            label="Prepare & balance buckets"
            top={layout.captionTop}
            fontSize={layout.captionFontSize}
          />
          <DeviceWindow
            width={layout.windowWidth}
            height={layout.windowHeight}
            top={layout.windowTop}
          >
            <CameraRig
              maxZoom={layout.maxZoom}
              keyframes={[
                { frame: 0, target: FULL_FRAME, zoom: 1.0 },
                { frame: 42, target: bucketCharts, zoom: 1.22 },
                { frame: 134, target: FULL_FRAME, zoom: 1.0 },
              ]}
            >
              <Img
                src={staticFile(tPrepare.file)}
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
              />
            </CameraRig>
          </DeviceWindow>
        </SceneFade>
      </Sequence>

      {/* 5. Training Studio Live Loss + Samples */}
      <Sequence from={startTraining} durationInFrames={d.trainingLive}>
        <SceneFade duration={d.trainingLive}>
          <SceneCaption
            index="05"
            label="Live loss & samples"
            top={layout.captionTop}
            fontSize={layout.captionFontSize}
          />
          <DeviceWindow
            width={layout.windowWidth}
            height={layout.windowHeight}
            top={layout.windowTop}
          >
            <CameraRig
              maxZoom={layout.maxZoom}
              keyframes={[
                { frame: 0, target: FULL_FRAME, zoom: 1.0 },
                { frame: 40, target: lossChart, zoom: 1.24 },
                { frame: 195, target: FULL_FRAME, zoom: 1.0 },
              ]}
            >
              {useLiveClips ? (
                <OffthreadVideo
                  src={staticFile(cTraining.file)}
                  muted
                  style={{ width: "100%", height: "100%", objectFit: "contain" }}
                />
              ) : (
                <Img
                  src={staticFile(tMonitor.file)}
                  style={{ width: "100%", height: "100%", objectFit: "contain" }}
                />
              )}
            </CameraRig>
          </DeviceWindow>
        </SceneFade>
      </Sequence>

      {/* 6. Outro */}
      <Sequence from={startOutro} durationInFrames={d.outro}>
        <OutroCard format={format} />
      </Sequence>
    </AbsoluteFill>
  );
}
