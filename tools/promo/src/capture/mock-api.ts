import type { Page, Route } from "playwright";
import { getDatasetArtwork, getTrainingSampleArtwork } from "./demo-artwork.js";
import {
  buildTrainingJob,
  DEMO_ACTIVE_TASKS,
  DEMO_ANALYTICS,
  DEMO_AUTH_SESSION,
  DEMO_BUCKETS,
  DEMO_CAPABILITIES,
  DEMO_CATALOG_STATUS,
  DEMO_DUPLICATES,
  DEMO_ENGINE_STATUS,
  DEMO_HEALTH,
  DEMO_ITEMS,
  DEMO_PREFLIGHT,
  DEMO_PROJECTS,
  DEMO_REMOTE_CONFIG,
  DEMO_SETTINGS,
  DEMO_SYSTEM_INFO,
  DEMO_TAGS,
  DEMO_TRAINING_PRESETS,
  DEMO_TRASH,
  HERO_JOB_ID,
  INITIAL_TRAINING_LOGS,
  type TrainingStreamFrame,
} from "./mock-data.js";
import type { TrainingJob } from "./types.js";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
};

function fulfillJson(route: Route, data: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    headers: CORS_HEADERS,
    body: JSON.stringify(data),
  });
}

function fulfillBinary(route: Route, body: Buffer, contentType: string) {
  return route.fulfill({
    status: 200,
    contentType,
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": "no-store",
    },
    body,
  });
}

interface MockApiOptions {
  initialJob: TrainingJob;
  initialLogs?: string[];
}

export async function installMockApi(page: Page, options: MockApiOptions): Promise<void> {
  const initialSnapshot = {
    type: "snapshot",
    job: options.initialJob,
    logs: options.initialLogs ?? INITIAL_TRAINING_LOGS,
  };

  // Targeted EventSource shim only for /api/training/jobs/*/stream URLs.
  // Injected as plain JS string so esbuild/tsx does not inject `__name()` helpers.
  await page.addInitScript(`
    (() => {
      const snapshot = ${JSON.stringify(initialSnapshot)};
      const NativeEventSource = window.EventSource;
      const listeners = [];

      window.__promoEmitTrainingSse = (payload) => {
        for (const listener of [...listeners]) {
          listener(payload);
        }
      };

      class PromoEventSource extends EventTarget {
        constructor(url) {
          super();
          this.url = String(url);
          this.readyState = 1;
          this.onopen = null;
          this.onmessage = null;
          this.onerror = null;
          this._listener = (payload) => {
            if (this.readyState === 2) return;
            const ev = new MessageEvent("message", { data: JSON.stringify(payload) });
            if (typeof this.onmessage === "function") this.onmessage(ev);
            this.dispatchEvent(ev);
          };
          listeners.push(this._listener);
          queueMicrotask(() => {
            if (this.readyState === 2) return;
            const openEv = new Event("open");
            if (typeof this.onopen === "function") this.onopen(openEv);
            this.dispatchEvent(openEv);
            this._listener(snapshot);
          });
        }
        close() {
          this.readyState = 2;
          const idx = listeners.indexOf(this._listener);
          if (idx !== -1) listeners.splice(idx, 1);
        }
      }

      function PatchedEventSource(url, init) {
        if (/\\/api\\/training\\/jobs\\/[^/]+\\/stream/.test(String(url))) {
          return new PromoEventSource(url);
        }
        return new NativeEventSource(url, init);
      }
      PatchedEventSource.CONNECTING = 0;
      PatchedEventSource.OPEN = 1;
      PatchedEventSource.CLOSED = 2;
      window.EventSource = PatchedEventSource;
    })();
  `);

  let currentJob: TrainingJob = options.initialJob;

  // Match only real API paths (avoid intercepting Vite modules like /src/lib/api/*.ts)
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(req.url());
    const p = url.pathname;

    // System & auth
    if (p === "/api/health") return fulfillJson(route, DEMO_HEALTH);
    if (p === "/api/auth/session") return fulfillJson(route, DEMO_AUTH_SESSION);
    if (p === "/api/system/info") return fulfillJson(route, DEMO_SYSTEM_INFO);
    if (p === "/api/system/capabilities") return fulfillJson(route, DEMO_CAPABILITIES);
    if (p === "/api/system/active-tasks") return fulfillJson(route, DEMO_ACTIVE_TASKS);
    if (p === "/api/system/settings") return fulfillJson(route, DEMO_SETTINGS);
    if (p === "/api/system/remote") return fulfillJson(route, DEMO_REMOTE_CONFIG);
    if (p === "/api/system/models/storage") {
      return fulfillJson(route, {
        data_dir: "C:/LoRAStudioData",
        hf_home: "C:/LoRAStudioData/hf_cache",
        search_paths: [],
        indexed_models: [],
      });
    }
    if (p === "/api/system/runtime/status") {
      return fulfillJson(route, { status: "ready", progress: 100, message: "Ready", error: null });
    }
    if (p === "/api/system/update/status") {
      return fulfillJson(route, {
        status: "up_to_date",
        current_version: "1.13.0",
        latest_version: "1.13.0",
      });
    }

    // Datasets & items
    if (p === "/api/datasets") return fulfillJson(route, DEMO_PROJECTS);
    if (p === "/api/datasets/trash") return fulfillJson(route, DEMO_TRASH);

    const dsDetailMatch = /^\/api\/datasets\/([^/]+)$/.exec(p);
    if (dsDetailMatch) {
      const ds = DEMO_PROJECTS.find((d) => d.id === dsDetailMatch[1]) ?? DEMO_PROJECTS[0];
      return fulfillJson(route, ds);
    }

    if (/^\/api\/datasets\/[^/]+\/items$/.test(p)) return fulfillJson(route, DEMO_ITEMS);
    if (/^\/api\/datasets\/[^/]+\/tags$/.test(p)) return fulfillJson(route, DEMO_TAGS);
    if (/^\/api\/datasets\/[^/]+\/buckets$/.test(p)) return fulfillJson(route, DEMO_BUCKETS);
    if (/^\/api\/datasets\/[^/]+\/analytics$/.test(p)) return fulfillJson(route, DEMO_ANALYTICS);
    if (/^\/api\/datasets\/[^/]+\/duplicates$/.test(p)) return fulfillJson(route, DEMO_DUPLICATES);
    if (/^\/api\/datasets\/[^/]+\/batch\/undo-status$/.test(p)) {
      return fulfillJson(route, { can_undo: false, label: "", affected_count: 0 });
    }
    if (/^\/api\/datasets\/[^/]+\/(autotag|autocrop|upscale|video-split|video-fps|video-caption)\/status$/.test(p)) {
      return fulfillJson(route, { status: "idle", progress: 0, message: "", error: null });
    }

    const mediaMatch = /^\/api\/datasets\/[^/]+\/items\/([^/]+)\/(image|thumb|original)$/.exec(p);
    if (mediaMatch) {
      const [, itemId, variant] = mediaMatch;
      const item = DEMO_ITEMS.find((it) => it.id === itemId) ?? DEMO_ITEMS[0];
      const art = getDatasetArtwork(
        item.id,
        item.width,
        item.height,
        variant === "original" ? "original" : variant === "thumb" ? "thumb" : "enhanced",
      );
      return fulfillBinary(route, art.body, art.contentType);
    }

    const itemDetailMatch = /^\/api\/datasets\/[^/]+\/items\/([^/]+)$/.exec(p);
    if (itemDetailMatch) {
      const item = DEMO_ITEMS.find((it) => it.id === itemDetailMatch[1]) ?? DEMO_ITEMS[0];
      return fulfillJson(route, item);
    }

    if (/^\/api\/datasets\/[^/]+\/items\/[^/]+\/upscale-preview\/active$/.test(p)) {
      return fulfillJson(route, null);
    }

    // Training
    if (p === "/api/training/presets") return fulfillJson(route, DEMO_TRAINING_PRESETS);
    if (p === "/api/training/catalog") return fulfillJson(route, DEMO_CATALOG_STATUS);
    if (p === "/api/training/engine/status") return fulfillJson(route, DEMO_ENGINE_STATUS);
    if (p === "/api/training/preflight") return fulfillJson(route, DEMO_PREFLIGHT);
    if (p === "/api/training/jobs") return fulfillJson(route, [currentJob]);

    const jobDetailMatch = /^\/api\/training\/jobs\/([^/]+)$/.exec(p);
    if (jobDetailMatch) {
      return fulfillJson(route, currentJob);
    }

    const compareMatch = /^\/api\/training\/jobs\/[^/]+\/compare$/.exec(p);
    if (compareMatch) {
      return fulfillJson(route, {
        job_id: HERO_JOB_ID,
        status: "idle",
        progress: 0,
        message: "",
        items: [],
      });
    }

    const sampleMatch = /^\/api\/training\/jobs\/[^/]+\/samples\/([^/]+)$/.exec(p);
    if (sampleMatch) {
      const art = getTrainingSampleArtwork(sampleMatch[1]);
      return fulfillBinary(route, art.body, art.contentType);
    }

    // Safe fallback so unhandled endpoints never stall capture
    if (p.includes("/training/jobs/")) {
      return fulfillJson(route, buildTrainingJob({ final: true }));
    }
    return fulfillJson(route, {});
  });
}

export async function emitTrainingStreamFrame(
  page: Page,
  frame: TrainingStreamFrame | { type: "snapshot"; job: TrainingJob; logs?: string[] },
): Promise<void> {
  await page.evaluate((payload) => {
    const promoWindow = window as unknown as {
      __promoEmitTrainingSse?: (data: unknown) => void;
    };
    promoWindow.__promoEmitTrainingSse?.(payload);
  }, frame);
}
