import { AbsoluteFill } from "remotion";
import { PROMO_THEME } from "../theme";

export function StudioBackdrop() {
  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(180deg, ${PROMO_THEME.studioTop} 0%, ${PROMO_THEME.studioMid} 52%, ${PROMO_THEME.studioBottom} 100%)`,
      }}
    >
      {/* Subtle neutral overhead studio key light */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(ellipse 68% 44% at 50% 0%, rgba(255, 255, 255, 0.055) 0%, rgba(255, 255, 255, 0) 70%)",
        }}
      />
    </AbsoluteFill>
  );
}
