import { spawn } from "node:child_process";

const STEPS = ["render:landscape", "render:portrait", "render:square", "render:gif"];

function runPnpmScript(script: string): Promise<void> {
  const isWin = process.platform === "win32";
  return new Promise((resolve, reject) => {
    const child = spawn(
      isWin ? "cmd.exe" : "pnpm",
      isWin ? ["/c", `pnpm run ${script}`] : ["run", script],
      { stdio: "inherit", shell: false },
    );
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`pnpm run ${script} failed with exit code ${code}`));
    });
  });
}

async function main() {
  for (const step of STEPS) {
    console.log(`[render-all] Running ${step}...`);
    await runPnpmScript(step);
  }
  console.log("[render-all] All promo formats rendered successfully.");
}

void main().catch((err) => {
  console.error("[render-all] Failed:", err);
  process.exit(1);
});
