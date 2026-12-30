import { boxFromNormalized, type PromoTimeline } from "./timeline";

export const FALLBACK_TIMELINE: PromoTimeline = {
  version: 1,
  capturedAt: new Date(0).toISOString(),
  viewport: {
    width: 1440,
    height: 900,
    deviceScaleFactor: 2,
  },
  theme: "dark",
  stills: {
    projectsHub: {
      id: "projectsHub",
      file: "captured/stills/01-projects-hub.png",
      width: 2880,
      height: 1800,
      targets: {
        heroCard: boxFromNormalized(0.06, 0.24, 0.28, 0.26),
        projectsGrid: boxFromNormalized(0.04, 0.22, 0.92, 0.42),
      },
    },
    datasetGallery: {
      id: "datasetGallery",
      file: "captured/stills/02-dataset-gallery.png",
      width: 2880,
      height: 1800,
      targets: {
        selectedCard: boxFromNormalized(0.03, 0.2, 0.16, 0.26),
        galleryArea: boxFromNormalized(0.02, 0.16, 0.68, 0.72),
        inspectorPanel: boxFromNormalized(0.72, 0.14, 0.27, 0.76),
      },
    },
    beforeAfterCompare: {
      id: "beforeAfterCompare",
      file: "captured/stills/03-before-after-compare.png",
      width: 2880,
      height: 1800,
      targets: {
        compareStage: boxFromNormalized(0.08, 0.16, 0.56, 0.68),
        dividerHandle: boxFromNormalized(0.35, 0.47, 0.03, 0.05),
        captionInput: boxFromNormalized(0.74, 0.18, 0.24, 0.24),
      },
    },
    prepareBuckets: {
      id: "prepareBuckets",
      file: "captured/stills/04-prepare-buckets.png",
      width: 2880,
      height: 1800,
      targets: {
        pipelineCard: boxFromNormalized(0.05, 0.15, 0.9, 0.22),
        bucketCharts: boxFromNormalized(0.05, 0.42, 0.9, 0.44),
      },
    },
    trainingMonitor: {
      id: "trainingMonitor",
      file: "captured/stills/05-training-monitor.png",
      width: 2880,
      height: 1800,
      targets: {
        telemetryCards: boxFromNormalized(0.08, 0.26, 0.84, 0.12),
        lossChart: boxFromNormalized(0.08, 0.36, 0.84, 0.3),
        sampleGallery: boxFromNormalized(0.08, 0.68, 0.84, 0.24),
      },
    },
  },
  clips: {
    beforeAfterDrag: {
      id: "beforeAfterDrag",
      file: "captured/clips/before-after-drag.mp4",
      fallbackStill: "captured/stills/03-before-after-compare.png",
      durationSec: 4.2,
      fps: 60,
      targets: {
        compareStage: boxFromNormalized(0.08, 0.16, 0.56, 0.68),
        dividerHandle: boxFromNormalized(0.35, 0.47, 0.03, 0.05),
      },
      events: [],
    },
    trainingLossLive: {
      id: "trainingLossLive",
      file: "captured/clips/training-loss-live.mp4",
      fallbackStill: "captured/stills/05-training-monitor.png",
      durationSec: 4.5,
      fps: 60,
      targets: {
        lossChart: boxFromNormalized(0.08, 0.34, 0.84, 0.32),
        sampleGallery: boxFromNormalized(0.08, 0.66, 0.84, 0.26),
      },
      events: [],
    },
  },
};
