import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Locator, Page } from "playwright";
import { boxFromNormalized, type NormalizedBox } from "../shared/timeline.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");

export interface ViewportSize {
  width: number;
  height: number;
}

export async function waitForAppReady(page: Page): Promise<void> {
  await page.waitForSelector("#studio-main", { state: "visible", timeout: 20_000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(250);
}

export async function waitForImagesLoaded(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll("img"));
    await Promise.all(
      imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise<void>((resolve) => {
          img.addEventListener("load", () => resolve(), { once: true });
          img.addEventListener("error", () => resolve(), { once: true });
        });
      }),
    );
  });
}

export async function measureBox(
  locator: Locator,
  viewport: ViewportSize,
  fallback: NormalizedBox = boxFromNormalized(0.1, 0.15, 0.8, 0.7),
): Promise<NormalizedBox> {
  try {
    const box = await locator.first().boundingBox({ timeout: 2500 });
    if (!box || box.width <= 0 || box.height <= 0) return fallback;
    const x = Math.max(0, Math.min(1, box.x / viewport.width));
    const y = Math.max(0, Math.min(1, box.y / viewport.height));
    const maxW = 1 - x;
    const maxH = 1 - y;
    const width = Math.max(0.02, Math.min(maxW, box.width / viewport.width));
    const height = Math.max(0.02, Math.min(maxH, box.height / viewport.height));
    return boxFromNormalized(x, y, width, height);
  } catch {
    return fallback;
  }
}

export function runCommand(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit", shell: false });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited with code ${code}`));
    });
  });
}

export async function transcodeWebmToMp4(
  inputWebm: string,
  outputMp4: string,
  trimStartSec: number,
  durationSec: number,
): Promise<boolean> {
  try {
    const args = [
      "-y",
      "-ss",
      trimStartSec.toFixed(3),
      "-t",
      durationSec.toFixed(3),
      "-i",
      inputWebm,
      "-r",
      "60",
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "16",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "-an",
      outputMp4,
    ];
    await runCommand("ffmpeg", args);
    return fs.existsSync(outputMp4);
  } catch (err) {
    console.warn("ffmpeg transcode failed:", err);
    return false;
  }
}

async function waitForHttpReady(url: string, timeoutMs = 25_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for dev server at ${url}`);
}

export interface WebServerHandle {
  url: string;
  stop: () => Promise<void>;
}

export async function startWebServerIfNeeded(): Promise<WebServerHandle> {
  const externalUrl = process.env.PROMO_APP_URL?.trim();
  if (externalUrl) {
    await waitForHttpReady(externalUrl);
    return { url: externalUrl, stop: async () => {} };
  }

  const port = 5199;
  const url = `http://127.0.0.1:${port}`;
  const isWin = process.platform === "win32";
  const child: ChildProcess = spawn(
    isWin ? "cmd.exe" : "pnpm",
    isWin
      ? ["/c", `pnpm --filter web exec vite --host 127.0.0.1 --port ${port} --strictPort`]
      : ["--filter", "web", "exec", "vite", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: REPO_ROOT,
      env: { ...process.env, VITE_API_URL: "" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  child.stdout?.on("data", () => {});
  child.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString().trim();
    if (text) console.warn("[vite]", text);
  });

  await waitForHttpReady(url);

  const stop = async () => {
    if (!child.pid) return;
    if (isWin) {
      await new Promise<void>((resolve) => {
        const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
        });
        killer.on("close", () => resolve());
        killer.on("error", () => resolve());
      });
    } else {
      child.kill("SIGTERM");
    }
  };

  return { url, stop };
}
