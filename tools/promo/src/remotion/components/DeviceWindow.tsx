import type { ReactNode } from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { PROMO_THEME } from "../theme";

interface DeviceWindowProps {
  width: number;
  height: number;
  offsetY: number;
  tiltDirection?: "left" | "right" | "none";
  children: ReactNode;
}

export function DeviceWindow({
  width,
  height,
  offsetY,
  tiltDirection = "left",
  children,
}: DeviceWindowProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 22, stiffness: 120, mass: 0.9 },
  });

  const translateY = interpolate(enter, [0, 1], [34, 0]);
  const scaleIn = interpolate(enter, [0, 1], [0.955, 1]);
  const opacity = interpolate(enter, [0, 0.45], [0, 1], { extrapolateRight: "clamp" });

  const tiltSign = tiltDirection === "none" ? 0 : tiltDirection === "left" ? 1 : -1;
  const rotateY = interpolate(enter, [0, 1], [tiltSign * 5.5, tiltSign * 0.6]);
  const rotateX = interpolate(enter, [0, 1], [3.2, 0.4]);

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        transform: `translateY(${offsetY}px)`,
        perspective: 1600,
      }}
    >
      <div
        style={{
          width,
          height,
          borderRadius: 20,
          overflow: "hidden",
          border: `1px solid ${PROMO_THEME.border}`,
          background: "#0b0d14",
          boxShadow:
            "0 44px 110px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255,255,255,0.04) inset, 0 0 80px rgba(16, 185, 129, 0.08)",
          opacity,
          transform: `translateY(${translateY}px) scale(${scaleIn}) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`,
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Minimal macOS/Tauri-inspired window chrome */}
        <div
          style={{
            height: 30,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 14px",
            background: "linear-gradient(180deg, rgba(24, 28, 40, 0.96), rgba(16, 19, 28, 0.96))",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#ef4444" }} />
            <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#f59e0b" }} />
            <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#10b981" }} />
          </div>
          <span
            style={{
              fontFamily: PROMO_THEME.fontFamily,
              fontSize: 11,
              fontWeight: 500,
              letterSpacing: "0.04em",
              color: "rgba(226, 232, 240, 0.55)",
            }}
          >
            LoRA Studio
          </span>
          <div style={{ width: 42 }} />
        </div>

        <div style={{ position: "relative", flex: 1, minHeight: 0, overflow: "hidden" }}>
          {children}
        </div>
      </div>
    </div>
  );
}
