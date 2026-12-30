import type { ReactNode } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { NormalizedBox } from "../../shared/timeline";

export interface CameraKeyframe {
  frame: number;
  target: NormalizedBox;
  zoom: number;
}

interface CameraRigProps {
  keyframes: CameraKeyframe[];
  maxZoom: number;
  children: ReactNode;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function CameraRig({ keyframes, maxZoom, children }: CameraRigProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (keyframes.length === 0) {
    return <div style={{ width: "100%", height: "100%" }}>{children}</div>;
  }

  let scale = clamp(keyframes[0].zoom, 1, maxZoom);
  let focusX = keyframes[0].target.centerX;
  let focusY = keyframes[0].target.centerY;

  for (let i = 1; i < keyframes.length; i += 1) {
    const kf = keyframes[i];
    if (frame < kf.frame) break;
    // Critically damped spring for smooth, zero-overshoot product-demo motion
    const progress = spring({
      frame: frame - kf.frame,
      fps,
      config: { damping: 32, stiffness: 82, mass: 1 },
    });
    const nextScale = clamp(kf.zoom, 1, maxZoom);
    scale += (nextScale - scale) * progress;
    focusX += (kf.target.centerX - focusX) * progress;
    focusY += (kf.target.centerY - focusY) * progress;
  }

  // Clamp pan so scaled content never reveals empty borders inside the window
  const maxOffsetPct = ((scale - 1) / (2 * scale)) * 100;
  const rawTx = (0.5 - focusX) * 100;
  const rawTy = (0.5 - focusY) * 100;
  const tx = clamp(rawTx, -maxOffsetPct, maxOffsetPct);
  const ty = clamp(rawTy, -maxOffsetPct, maxOffsetPct);

  return (
    <div style={{ width: "100%", height: "100%", overflow: "hidden", position: "relative" }}>
      <div
        style={{
          width: "100%",
          height: "100%",
          transformOrigin: "center center",
          transform: `scale(${scale.toFixed(4)}) translate3d(${tx.toFixed(3)}%, ${ty.toFixed(3)}%, 0)`,
          willChange: "transform",
        }}
      >
        {children}
      </div>
    </div>
  );
}
