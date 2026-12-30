import { interpolate, useCurrentFrame } from "remotion";
import { PROMO_THEME } from "../theme";

interface SceneCaptionProps {
  index: string;
  label: string;
  top: number;
  fontSize: number;
}

export function SceneCaption({ index, label, top, fontSize }: SceneCaptionProps) {
  const frame = useCurrentFrame();

  const opacity = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" });
  const translateY = interpolate(frame, [0, 12], [4, 0], { extrapolateRight: "clamp" });

  return (
    <div
      style={{
        position: "absolute",
        top,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: 30,
        opacity,
        transform: `translateY(${translateY}px)`,
      }}
    >
      <div
        style={{
          display: "inline-flex",
          alignItems: "baseline",
          gap: 10,
          fontSize,
          lineHeight: 1.2,
          letterSpacing: "-0.015em",
        }}
      >
        <span
          style={{
            fontFamily: PROMO_THEME.fontMono,
            fontSize: Math.round(fontSize * 0.85),
            fontWeight: 500,
            color: PROMO_THEME.textDim,
          }}
        >
          {index}
        </span>
        <span style={{ color: PROMO_THEME.dash, fontFamily: PROMO_THEME.fontSans }}>—</span>
        <span
          style={{
            fontFamily: PROMO_THEME.fontSans,
            fontWeight: 500,
            color: PROMO_THEME.textSecondary,
          }}
        >
          {label}
        </span>
      </div>
    </div>
  );
}
