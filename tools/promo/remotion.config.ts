import fs from "node:fs";
import { Config } from "@remotion/cli/config";
import { chromium } from "playwright";

Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);

try {
  const pwChrome = chromium.executablePath();
  if (pwChrome && fs.existsSync(pwChrome)) {
    Config.setBrowserExecutable(pwChrome);
  }
} catch {
  // fall back to Remotion's managed browser discovery
}
