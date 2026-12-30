import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { PROMO_THEME } from "../theme";

interface SceneCaptionProps {
  step: string;
  title: string;
  subtitle: string;
  placement: "overlay" | "header";
  paddingX: number;
}

export function SceneCaption({
  step,
  title,
  subtitle,
  placement,
  paddingX,
}: SceneCaptionProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame: Math.max(0, frame - 6),
    fps,
    config: { damping: 22, stiffness: 130 },
  });
  const translateY = interpolate(enter, [0, 1], [16, 0]);
  const opacity = interpolate(enter, [0, 0.55], [0, 1], { extrapolateRight: "clamp" });

  if (placement === "header") {
    return (
      <div
        style={{
          position: "absolute",
          top: 56,
          left: paddingX,
          right: paddingX,
          zIndex: 50,
          opacity,
          transform: `translateY(${translateY}px)`,
          fontFamily: PROMO_THEME.fontFamily,
          textAlign: "center",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 14px",
            borderRadius: 999,
            border: `1px solid ${PROMO_THEME.borderBright}`,
            background: "rgba(16, 185, 129, 0.14)",
            color: PROMO_THEME.emeraldLight,
            fontSize: 13,
            fontWeight: 700,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            marginBottom: 14,
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: PROMO_THEME.emeraldLight,
            }}
          />
          {step}
        </div>
        <h2
          style={{
            margin: 0,
            fontSize: 44,
            lineHeight: 1.08,
            fontWeight: 700,
            color: PROMO_THEME.text,
            letterSpacing: "-0.025em",
          }}
        >
          {title}
        </h2>
        <p
          style={{
            margin: "10px auto 0",
            maxWidth: 780,
            fontSize: 20,
            lineHeight: 1.38,
            color: PROMO_THEME.textMuted,
          }}
        >
          {subtitle}
        </p>
      </div>
    );
  }

  return (
    <div
      style={{
        position: "absolute",
        left: paddingX,
        bottom: 44,
        zIndex: 50,
        opacity,
        transform: `translateY(${translateY}px)`,
        fontFamily: PROMO_THEME.fontFamily,
      }}
    >
      <div
        style={{
          display: "inline-flex",
          flexDirection: "column",
          gap: 5,
          padding: "16px 22px",
          borderRadius: 16,
          border: `1px solid ${PROMO_THEME.border}`,
          background: "rgba(9, 13, 22, 0.84)",
          backdropFilter: "blur(14px)",
          boxShadow: "0 18px 46px rgba(0, 0, 0, 0.45)",
          maxWidth: 620,
        }}
      >
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: "0.11em",
            textTransform: "uppercase",
            color: PROMO_THEME.emeraldLight,
          }}
        >
          {step}
        </span>
        <span
          style={{
            fontSize: 26,
            fontWeight: 700,
            lineHeight: 1.15,
            color: PROMO_THEME.text,
            letterSpacing: "-0.02em",
          }}
        >
          {title}
        </span>
        <span
          style={{
            fontSize: 15,
            lineHeight: 1.35,
            color: PROMO_THEME.textMuted,
          }}
        >
          {subtitle}
        </span>
      </div>
    </div>
  );
}
