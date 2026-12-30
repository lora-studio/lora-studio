import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import {
  boxFromNormalized,
  type CursorClickEvent,
  type PromoTimeline,
} from "../shared/timeline.js";
import {
  measureBox,
  startWebServerIfNeeded,
  transcodeWebmToMp4,
  waitForAppReady,
  waitForImagesLoaded,
} from "./capture-helpers.js";
import { emitTrainingStreamFrame, installMockApi } from "./mock-api.js";
import {
  buildLiveTrainingStreamFrames,
  buildTrainingJob,
  HERO_ITEM_ID,
  HERO_JOB_ID,
  HERO_PROJECT_ID,
  INITIAL_TRAINING_LOGS,
} from "./mock-data.js";

const VIEWPORT = { width: 1440, height: 900 };
const DEVICE_SCALE_FACTOR = 2;
const OUT_DIR = path.resolve(import.meta.dirname, "../../public/captured");
const STILLS_DIR = path.join(OUT_DIR, "stills");
const CLIPS_DIR = path.join(OUT_DIR, "clips");
const TEMP_VIDEO_DIR = path.join(OUT_DIR, ".tmp-video");

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

async function captureStills(browser: Browser, baseUrl: string): Promise<PromoTimeline["stills"]> {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: DEVICE_SCALE_FACTOR,
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.on("pageerror", (err) => console.error("[pageerror]", err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error("[console.error]", msg.text());
  });
  const finalJob = buildTrainingJob({ final: true });
  await installMockApi(page, {
    initialJob: finalJob,
    initialLogs: [
      ...INITIAL_TRAINING_LOGS,
      "step 950/1000 | loss: 0.0468 | lr: 1.00e-4 | 1.85 it/s | VRAM: 16.4 GB",
    ],
  });

  // 1. Projects Hub
  console.log("[capture] Still 1/5: Projects Hub");
  await page.goto(`${baseUrl}/projects`, { waitUntil: "domcontentloaded" });
  await waitForAppReady(page);
  const heroCardLocator = page.locator('button[aria-label="Open project Editorial Portrait LoRA"]');
  await heroCardLocator.waitFor({ state: "visible", timeout: 15_000 });
  const heroCardBox = await measureBox(heroCardLocator, VIEWPORT);
  const projectsGridBox = await measureBox(page.locator("#studio-main"), VIEWPORT);
  await page.screenshot({ path: path.join(STILLS_DIR, "01-projects-hub.png") });

  // 2. Dataset Studio Gallery + Inspector
  console.log("[capture] Still 2/5: Dataset Studio Gallery + Inspector");
  await heroCardLocator.click();
  const firstCardLocator = page.locator(`[data-gallery-item-id="${HERO_ITEM_ID}"]`);
  await firstCardLocator.waitFor({ state: "visible", timeout: 15_000 });
  await waitForImagesLoaded(page);
  await firstCardLocator.click();
  await page.waitForTimeout(300);
  const selectedCardBox = await measureBox(firstCardLocator, VIEWPORT);
  const galleryAreaBox = await measureBox(page.locator('[role="grid"]').first(), VIEWPORT);
  const inspectorBox = boxFromNormalized(0.72, 0.14, 0.27, 0.78);
  await page.screenshot({ path: path.join(STILLS_DIR, "02-dataset-gallery.png") });

  // 3. Before / After Compare + Caption Inspector
  console.log("[capture] Still 3/5: Before / After Compare");
  await firstCardLocator.dblclick();
  const compareBtn = page.getByRole("button", { name: "Compare", exact: true });
  await compareBtn.waitFor({ state: "visible", timeout: 15_000 });
  await compareBtn.click();
  await waitForImagesLoaded(page);
  await page.waitForTimeout(350);
  const dividerLocator = page.locator(
    'button[aria-label="Drag comparison divider. Use arrow keys to adjust."]',
  );
  await dividerLocator.waitFor({ state: "visible", timeout: 15_000 });
  const dividerBox = await measureBox(dividerLocator, VIEWPORT);
  const compareStageBox = await measureBox(
    dividerLocator.locator("xpath=ancestor::div[contains(@class,'bg-muted')]").first(),
    VIEWPORT,
    boxFromNormalized(0.06, 0.15, 0.62, 0.7),
  );
  const captionBox = await measureBox(page.locator("#photo-detail-caption"), VIEWPORT);
  await page.screenshot({ path: path.join(STILLS_DIR, "03-before-after-compare.png") });

  // 4. Prepare & Bucket Health
  console.log("[capture] Still 4/5: Prepare & Bucket Health");
  const prepareBtn = page
    .locator('nav[aria-label="Project workflow steps"] button')
    .filter({ hasText: /Prepare/i });
  await prepareBtn.click();
  await page.waitForTimeout(600);
  await waitForAppReady(page);
  const pipelineCardBox = boxFromNormalized(0.04, 0.14, 0.92, 0.24);
  const bucketChartsBox = boxFromNormalized(0.04, 0.41, 0.92, 0.48);
  await page.screenshot({ path: path.join(STILLS_DIR, "04-prepare-buckets.png") });

  // 5. Training Monitor (Final Snapshot)
  console.log("[capture] Still 5/5: Training Monitor");
  await page.goto(`${baseUrl}/projects/${HERO_PROJECT_ID}/train/${HERO_JOB_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await waitForAppReady(page);
  await page.waitForSelector(".recharts-surface", { state: "visible", timeout: 15_000 });
  await waitForImagesLoaded(page);
  await page.waitForTimeout(450);
  const lossChartBox = await measureBox(page.locator(".recharts-surface").first(), VIEWPORT);
  const telemetryBox = boxFromNormalized(0.08, 0.24, 0.84, 0.14);
  const sampleGalleryBox = boxFromNormalized(0.08, 0.68, 0.84, 0.24);
  await page.screenshot({ path: path.join(STILLS_DIR, "05-training-monitor.png") });

  await context.close();

  return {
    projectsHub: {
      id: "projectsHub",
      file: "captured/stills/01-projects-hub.png",
      width: VIEWPORT.width * DEVICE_SCALE_FACTOR,
      height: VIEWPORT.height * DEVICE_SCALE_FACTOR,
      targets: { heroCard: heroCardBox, projectsGrid: projectsGridBox },
    },
    datasetGallery: {
      id: "datasetGallery",
      file: "captured/stills/02-dataset-gallery.png",
      width: VIEWPORT.width * DEVICE_SCALE_FACTOR,
      height: VIEWPORT.height * DEVICE_SCALE_FACTOR,
      targets: {
        selectedCard: selectedCardBox,
        galleryArea: galleryAreaBox,
        inspectorPanel: inspectorBox,
      },
    },
    beforeAfterCompare: {
      id: "beforeAfterCompare",
      file: "captured/stills/03-before-after-compare.png",
      width: VIEWPORT.width * DEVICE_SCALE_FACTOR,
      height: VIEWPORT.height * DEVICE_SCALE_FACTOR,
      targets: {
        compareStage: compareStageBox,
        dividerHandle: dividerBox,
        captionInput: captionBox,
      },
    },
    prepareBuckets: {
      id: "prepareBuckets",
      file: "captured/stills/04-prepare-buckets.png",
      width: VIEWPORT.width * DEVICE_SCALE_FACTOR,
      height: VIEWPORT.height * DEVICE_SCALE_FACTOR,
      targets: { pipelineCard: pipelineCardBox, bucketCharts: bucketChartsBox },
    },
    trainingMonitor: {
      id: "trainingMonitor",
      file: "captured/stills/05-training-monitor.png",
      width: VIEWPORT.width * DEVICE_SCALE_FACTOR,
      height: VIEWPORT.height * DEVICE_SCALE_FACTOR,
      targets: {
        telemetryCards: telemetryBox,
        lossChart: lossChartBox,
        sampleGallery: sampleGalleryBox,
      },
    },
  };
}

async function captureBeforeAfterClip(
  browser: Browser,
  baseUrl: string,
): Promise<PromoTimeline["clips"]["beforeAfterDrag"]> {
  console.log("[capture] Clip 1/2: Before / After slider drag");
  const context = await browser.newContext({
    viewport: VIEWPORT,
    colorScheme: "dark",
    recordVideo: { dir: TEMP_VIDEO_DIR, size: VIEWPORT },
  });
  const page = await context.newPage();
  const videoCreatedAt = Date.now();
  await installMockApi(page, { initialJob: buildTrainingJob({ final: true }) });

  await page.goto(`${baseUrl}/projects/${HERO_PROJECT_ID}/data/items/${HERO_ITEM_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await waitForAppReady(page);
  const compareBtn = page.getByRole("button", { name: "Compare", exact: true });
  await compareBtn.waitFor({ state: "visible", timeout: 15_000 });
  await compareBtn.click();
  await waitForImagesLoaded(page);
  await page.waitForTimeout(450);

  const dividerLocator = page.locator(
    'button[aria-label="Drag comparison divider. Use arrow keys to adjust."]',
  );
  await dividerLocator.waitFor({ state: "visible", timeout: 15_000 });
  const dividerRect = await dividerLocator.boundingBox();
  const stageBox = await measureBox(
    dividerLocator.locator("xpath=ancestor::div[contains(@class,'bg-muted')]").first(),
    VIEWPORT,
    boxFromNormalized(0.06, 0.15, 0.62, 0.7),
  );
  const dividerBox = await measureBox(dividerLocator, VIEWPORT);

  const clipStartSec = Math.max(0, (Date.now() - videoCreatedAt) / 1000);
  const events: CursorClickEvent[] = [];

  if (dividerRect) {
    const startX = dividerRect.x + dividerRect.width / 2;
    const startY = dividerRect.y + dividerRect.height / 2;
    const stageLeft = stageBox.x * VIEWPORT.width;
    const stageWidth = stageBox.width * VIEWPORT.width;

    const waypoints = [
      stageLeft + stageWidth * 0.22,
      stageLeft + stageWidth * 0.78,
      stageLeft + stageWidth * 0.44,
    ];

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    events.push({ timeSec: 0, x: startX / VIEWPORT.width, y: startY / VIEWPORT.height, kind: "down" });

    let prevX = startX;
    let elapsed = 0;
    for (const targetX of waypoints) {
      const steps = 28;
      for (let i = 1; i <= steps; i += 1) {
        const t = easeInOutCubic(i / steps);
        const cx = prevX + (targetX - prevX) * t;
        await page.mouse.move(cx, startY);
        await page.waitForTimeout(42);
        elapsed += 0.042;
        events.push({
          timeSec: Number(elapsed.toFixed(3)),
          x: Number((cx / VIEWPORT.width).toFixed(4)),
          y: Number((startY / VIEWPORT.height).toFixed(4)),
          kind: "move",
        });
      }
      prevX = targetX;
      await page.waitForTimeout(220);
      elapsed += 0.22;
    }

    await page.mouse.up();
    events.push({
      timeSec: Number(elapsed.toFixed(3)),
      x: Number((prevX / VIEWPORT.width).toFixed(4)),
      y: Number((startY / VIEWPORT.height).toFixed(4)),
      kind: "up",
    });
  }

  const clipDurationSec = Math.max(3.8, (Date.now() - videoCreatedAt) / 1000 - clipStartSec);
  const video = page.video();
  await context.close();

  const outMp4 = path.join(CLIPS_DIR, "before-after-drag.mp4");
  if (video) {
    const rawWebm = await video.path();
    await transcodeWebmToMp4(rawWebm, outMp4, clipStartSec, clipDurationSec);
  }

  return {
    id: "beforeAfterDrag",
    file: "captured/clips/before-after-drag.mp4",
    fallbackStill: "captured/stills/03-before-after-compare.png",
    durationSec: Number(Math.min(4.8, clipDurationSec).toFixed(2)),
    fps: 60,
    targets: { compareStage: stageBox, dividerHandle: dividerBox },
    events,
  };
}

async function captureTrainingClip(
  browser: Browser,
  baseUrl: string,
): Promise<PromoTimeline["clips"]["trainingLossLive"]> {
  console.log("[capture] Clip 2/2: Training live loss curve + samples");
  const context = await browser.newContext({
    viewport: VIEWPORT,
    colorScheme: "dark",
    recordVideo: { dir: TEMP_VIDEO_DIR, size: VIEWPORT },
  });
  const page = await context.newPage();
  const videoCreatedAt = Date.now();
  await installMockApi(page, { initialJob: buildTrainingJob({ final: false }) });

  await page.goto(`${baseUrl}/projects/${HERO_PROJECT_ID}/train/${HERO_JOB_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await waitForAppReady(page);
  await page.waitForSelector(".recharts-surface", { state: "visible", timeout: 15_000 });
  await page.waitForTimeout(450);

  const lossChartBox = await measureBox(page.locator(".recharts-surface").first(), VIEWPORT);
  const sampleGalleryBox = boxFromNormalized(0.08, 0.66, 0.84, 0.26);

  const clipStartSec = Math.max(0, (Date.now() - videoCreatedAt) / 1000);
  const frames = buildLiveTrainingStreamFrames();
  let scrolledToSamples = false;
  for (const frame of frames) {
    await emitTrainingStreamFrame(page, frame);
    if (!scrolledToSamples && frame.type === "sample" && frame.sample?.step === 750) {
      scrolledToSamples = true;
      await page.evaluate(async () => {
        const root = document.querySelector("#studio-main");
        const viewport =
          root?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]') ??
          Array.from(root?.querySelectorAll<HTMLElement>("*") ?? []).find(
            (el) => el.scrollHeight > el.clientHeight + 80,
          );
        if (!viewport) return;
        const startTop = viewport.scrollTop;
        const targetTop = Math.min(viewport.scrollHeight - viewport.clientHeight, startTop + 440);
        const steps = 16;
        for (let i = 1; i <= steps; i += 1) {
          const t = i / steps;
          const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
          viewport.scrollTop = startTop + (targetTop - startTop) * eased;
          await new Promise((r) => setTimeout(r, 30));
        }
      });
    }
    await page.waitForTimeout(frame.type === "metric" ? 115 : 40);
  }
  await page.waitForTimeout(650);

  const clipDurationSec = Math.max(4.0, (Date.now() - videoCreatedAt) / 1000 - clipStartSec);
  const video = page.video();
  await context.close();

  const outMp4 = path.join(CLIPS_DIR, "training-loss-live.mp4");
  if (video) {
    const rawWebm = await video.path();
    await transcodeWebmToMp4(rawWebm, outMp4, clipStartSec, clipDurationSec);
  }

  return {
    id: "trainingLossLive",
    file: "captured/clips/training-loss-live.mp4",
    fallbackStill: "captured/stills/05-training-monitor.png",
    durationSec: Number(Math.min(5.0, clipDurationSec).toFixed(2)),
    fps: 60,
    targets: { lossChart: lossChartBox, sampleGallery: sampleGalleryBox },
    events: [],
  };
}

async function main() {
  fs.mkdirSync(STILLS_DIR, { recursive: true });
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  fs.rmSync(TEMP_VIDEO_DIR, { recursive: true, force: true });
  fs.mkdirSync(TEMP_VIDEO_DIR, { recursive: true });

  const server = await startWebServerIfNeeded();
  console.log(`[capture] App ready at ${server.url}`);

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ headless: true });
    const stills = await captureStills(browser, server.url);
    const beforeAfterDrag = await captureBeforeAfterClip(browser, server.url);
    const trainingLossLive = await captureTrainingClip(browser, server.url);

    const timeline: PromoTimeline = {
      version: 1,
      capturedAt: new Date().toISOString(),
      viewport: { ...VIEWPORT, deviceScaleFactor: DEVICE_SCALE_FACTOR },
      theme: "dark",
      stills,
      clips: { beforeAfterDrag, trainingLossLive },
    };

    const timelinePath = path.join(OUT_DIR, "timeline.json");
    fs.writeFileSync(timelinePath, JSON.stringify(timeline, null, 2), "utf8");
    console.log(`[capture] Done! Timeline saved to ${timelinePath}`);
  } finally {
    await browser?.close().catch(() => {});
    await server.stop().catch(() => {});
    fs.rmSync(TEMP_VIDEO_DIR, { recursive: true, force: true });
  }
}

void main().catch((err) => {
  console.error("[capture] Failed:", err);
  process.exit(1);
});
