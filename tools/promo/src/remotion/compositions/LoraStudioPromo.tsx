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

function SceneFade({ duration, children }: { duration: number; children: React.ReactNode }) {
  const frame = useCurrentFrame();
  const opacity = interpolate(
    frame,
    [0, 12, duration - 12, duration],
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
  const galleryArea = tGallery.targets.galleryArea ?? FULL_FRAME;
  const inspectorPanel = tGallery.targets.inspectorPanel ?? FULL_FRAME;
  const compareStage = cCompare.targets.compareStage ?? tCompare.targets.compareStage ?? FULL_FRAME;
  const pipelineCard = tPrepare.targets.pipelineCard ?? FULL_FRAME;
  const bucketCharts = tPrepare.targets.bucketCharts ?? FULL_FRAME;
  const lossChart = cTraining.targets.lossChart ?? tMonitor.targets.lossChart ?? FULL_FRAME;
  const sampleGallery =
    cTraining.targets.sampleGallery ?? tMonitor.targets.sampleGallery ?? FULL_FRAME;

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

      {/* 0. Intro */}
      <Sequence from={startIntro} durationInFrames={d.intro}>
        <IntroCard format={format} />
      </Sequence>

      {/* 1. Projects Hub */}
      <Sequence from={startProjects} durationInFrames={d.projectsHub}>
        <SceneFade duration={d.projectsHub}>
          <SceneCaption
            step="01 · Projects Hub"
            title="Every LoRA project in one place"
            subtitle="Track datasets, preparation health, active runs, and exported checkpoints."
            placement={layout.captionPlacement}
            paddingX={layout.paddingX}
          />
          <DeviceWindow
            width={layout.windowWidth}
            height={layout.windowHeight}
            offsetY={layout.windowOffsetY}
            tiltDirection="left"
          >
            <CameraRig
              maxZoom={layout.maxZoom}
              keyframes={[
                { frame: 0, target: FULL_FRAME, zoom: 1.0 },
                { frame: 48, target: heroCard, zoom: 1.38 },
              ]}
            >
              <Img
                src={staticFile(tProjects.file)}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
              <AnimatedCursor
                stops={[
                  { frame: 18, x: 0.62, y: 0.72 },
                  { frame: 76, x: heroCard.centerX, y: heroCard.centerY },
                  { frame: 112, x: heroCard.centerX, y: heroCard.centerY, click: true },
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
            step="02 · Dataset Studio"
            title="Curate & caption at full speed"
            subtitle="Browse high-res galleries alongside instant trigger-word and tag editing."
            placement={layout.captionPlacement}
            paddingX={layout.paddingX}
          />
          <DeviceWindow
            width={layout.windowWidth}
            height={layout.windowHeight}
            offsetY={layout.windowOffsetY}
            tiltDirection="right"
          >
            <CameraRig
              maxZoom={layout.maxZoom}
              keyframes={[
                { frame: 0, target: FULL_FRAME, zoom: 1.0 },
                { frame: 36, target: galleryArea, zoom: 1.24 },
                { frame: 108, target: inspectorPanel, zoom: 1.38 },
              ]}
            >
              <Img
                src={staticFile(tGallery.file)}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
              <AnimatedCursor
                stops={[
                  { frame: 14, x: 0.42, y: 0.56 },
                  { frame: 52, x: selectedCard.centerX, y: selectedCard.centerY, click: true },
                  { frame: 118, x: inspectorPanel.centerX, y: 0.34 },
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
            step="03 · Before / After Compare"
            title="Inspect every upscaled detail"
            subtitle="Live split-slider comparison and synchronized loupe before committing changes."
            placement={layout.captionPlacement}
            paddingX={layout.paddingX}
          />
          <DeviceWindow
            width={layout.windowWidth}
            height={layout.windowHeight}
            offsetY={layout.windowOffsetY}
            tiltDirection="left"
          >
            <CameraRig
              maxZoom={layout.maxZoom}
              keyframes={[
                { frame: 0, target: FULL_FRAME, zoom: 1.0 },
                { frame: 34, target: compareStage, zoom: 1.22 },
                { frame: 205, target: FULL_FRAME, zoom: 1.06 },
              ]}
            >
              {useLiveClips ? (
                <OffthreadVideo
                  src={staticFile(cCompare.file)}
                  muted
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                <Img
                  src={staticFile(tCompare.file)}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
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
            step="04 · Prepare & Health"
            title="Clean data & balance buckets"
            subtitle="Guided pipeline detects duplicates, low-res shots, and aspect-ratio crop loss."
            placement={layout.captionPlacement}
            paddingX={layout.paddingX}
          />
          <DeviceWindow
            width={layout.windowWidth}
            height={layout.windowHeight}
            offsetY={layout.windowOffsetY}
            tiltDirection="right"
          >
            <CameraRig
              maxZoom={layout.maxZoom}
              keyframes={[
                { frame: 0, target: FULL_FRAME, zoom: 1.0 },
                { frame: 32, target: pipelineCard, zoom: 1.24 },
                { frame: 102, target: bucketCharts, zoom: 1.28 },
              ]}
            >
              <Img
                src={staticFile(tPrepare.file)}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            </CameraRig>
          </DeviceWindow>
        </SceneFade>
      </Sequence>

      {/* 5. Training Studio Live Loss + Samples */}
      <Sequence from={startTraining} durationInFrames={d.trainingLive}>
        <SceneFade duration={d.trainingLive}>
          <SceneCaption
            step="05 · Live Training Studio"
            title="Watch loss drop & samples evolve"
            subtitle="Real-time SSE telemetry, loss curves, VRAM stats, and intermediate previews."
            placement={layout.captionPlacement}
            paddingX={layout.paddingX}
          />
          <DeviceWindow
            width={layout.windowWidth}
            height={layout.windowHeight}
            offsetY={layout.windowOffsetY}
            tiltDirection="left"
          >
            <CameraRig
              maxZoom={layout.maxZoom}
              keyframes={[
                { frame: 0, target: FULL_FRAME, zoom: 1.0 },
                { frame: 40, target: lossChart, zoom: 1.32 },
                { frame: 175, target: sampleGallery, zoom: 1.22 },
              ]}
            >
              {useLiveClips ? (
                <OffthreadVideo
                  src={staticFile(cTraining.file)}
                  muted
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                <Img
                  src={staticFile(tMonitor.file)}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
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
