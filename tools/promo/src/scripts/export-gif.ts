import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PROMO_ROOT = path.resolve(import.meta.dirname, "../..");
const REPO_ROOT = path.resolve(PROMO_ROOT, "../..");
const INPUT_MP4 = path.join(PROMO_ROOT, "out/lora-studio-16x9.mp4");
const OUTPUT_GIF = path.join(PROMO_ROOT, "out/dataset-studio.gif");
const DOCS_GIF = path.join(REPO_ROOT, "docs/dataset-studio.gif");

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: "inherit", shell: false });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}`));
    });
  });
}

async function main() {
  const copyToDocs = process.argv.includes("--copy-to-docs");
  if (!fs.existsSync(INPUT_MP4)) {
    throw new Error(
      `Input video not found at ${INPUT_MP4}. Run "pnpm run render:landscape" first.`,
    );
  }

  fs.mkdirSync(path.dirname(OUTPUT_GIF), { recursive: true });
  const filterGraph =
    "fps=20,scale=960:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3";

  console.log("[export-gif] Encoding optimized GIF...");
  await runFfmpeg(["-y", "-i", INPUT_MP4, "-vf", filterGraph, "-loop", "0", OUTPUT_GIF]);

  const sizeMb = (fs.statSync(OUTPUT_GIF).size / (1024 * 1024)).toFixed(2);
  console.log(`[export-gif] Wrote ${OUTPUT_GIF} (${sizeMb} MB)`);

  if (copyToDocs) {
    fs.copyFileSync(OUTPUT_GIF, DOCS_GIF);
    console.log(`[export-gif] Copied to ${DOCS_GIF}`);
  }
}

void main().catch((err) => {
  console.error("[export-gif] Failed:", err);
  process.exit(1);
});
