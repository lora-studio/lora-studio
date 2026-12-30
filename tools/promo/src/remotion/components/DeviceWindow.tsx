import type { ReactNode } from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CHROME_HEIGHT, PROMO_THEME } from "../theme";

interface DeviceWindowProps {
  width: number;
  height: number;
  top: number;
  children: ReactNode;
}

export function DeviceWindow({ width, height, top, children }: DeviceWindowProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 32, stiffness: 120, mass: 1 },
  });

  const opacity = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" });
  const scaleIn = interpolate(enter, [0, 1], [0.988, 1]);
  const translateY = interpolate(enter, [0, 1], [10, 0]);

  return (
    <div
      style={{
        position: "absolute",
        top,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width,
          height,
          borderRadius: 14,
          overflow: "hidden",
          border: `1px solid ${PROMO_THEME.windowBorder}`,
          background: PROMO_THEME.windowBg,
          boxShadow:
            "0 40px 100px rgba(0, 0, 0, 0.68), 0 12px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06)",
          opacity,
          transform: `translateY(${translateY.toFixed(2)}px) scale(${scaleIn.toFixed(4)})`,
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Minimal monochrome window chrome */}
        <div
          style={{
            height: CHROME_HEIGHT,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 12px",
            backgroundColor: PROMO_THEME.windowChromeBg,
            borderBottom: "1px solid rgba(255, 255, 255, 0.07)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {[0, 1, 2].map((idx) => (
              <span
                key={idx}
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  backgroundColor: "rgba(255, 255, 255, 0.16)",
                }}
              />
            ))}
          </div>
          <span
            style={{
              fontFamily: PROMO_THEME.fontMono,
              fontSize: 11,
              fontWeight: 500,
              letterSpacing: "0.02em",
              color: PROMO_THEME.textDim,
            }}
          >
            lora-studio
          </span>
          <div style={{ width: 36 }} />
        </div>

        <div
          style={{
            position: "relative",
            flex: 1,
            minHeight: 0,
            overflow: "hidden",
            backgroundColor: PROMO_THEME.windowBg,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
