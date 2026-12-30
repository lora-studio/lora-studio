# LoRA Studio Promo Studio

Isolated **Playwright + Remotion** workspace for generating smooth motion-graphics demo videos, README GIFs, and Retina screenshots of LoRA Studio without touching the main monorepo `pnpm-workspace.yaml` or CI checks.

## One-Time Setup

```powershell
Set-Location tools/promo
pnpm install
pnpm run install:browsers
```

`ffmpeg` must be available on `PATH` for CFR 60 FPS video transcoding and GIF export.

## Workflow

1. **Capture assets from the live UI (mocked `/api/*` + SSE):**

   ```powershell
   pnpm run capture
   ```

   This starts the `apps/web` Vite server temporarily (or reuses `PROMO_APP_URL` if set), captures:
   - `public/captured/stills/` — 5 Retina (`2880x1800`) PNG screenshots
   - `public/captured/clips/` — 2 CFR 60 FPS live interactive MP4 clips (Before/After slider drag & live Training loss curve)
   - `public/captured/timeline.json` — real normalized `boundingBox()` coordinates for spring camera zoom & cursor choreography

2. **Preview and tweak motion graphics in Remotion Studio:**

   ```powershell
   pnpm run studio
   ```

   Switch between the three compositions sharing the same captured assets:
   - `PromoLandscape` (`1920x1080`, 60 FPS) — website, YouTube, README GIF
   - `PromoPortrait` (`1080x1350`, 4:5, 60 FPS) — LinkedIn / X feed
   - `PromoSquare` (`1080x1080`, 1:1, 60 FPS) — social cards

3. **Render exports:**

   ```powershell
   pnpm run render:landscape
   pnpm run render:portrait
   pnpm run render:square
   pnpm run render:gif

   # Or render everything at once:
   pnpm run render:all
   ```

   Outputs are saved in `tools/promo/out/` (gitignored). To update the README GIF directly:

   ```powershell
   pnpm exec tsx src/scripts/export-gif.ts --copy-to-docs
   ```

## Custom Demo Artwork

By default, `src/capture/demo-artwork.ts` generates crisp studio SVG portraits, a dramatic Before/After blur/sharp pair, and progressive training sample previews on the fly.

To substitute real photos without committing binaries to Git, drop matching PNG/JPG/WebP files into `tools/promo/assets/custom/` (gitignored):

- `item-01.png` .. `item-12.png`
- `item-01-original.png` (optional Before image for the split slider)
- `step_000250.png`, `step_000500.png`, `step_000750.png`, `step_000950.png`
