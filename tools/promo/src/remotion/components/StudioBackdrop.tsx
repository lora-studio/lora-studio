import { AbsoluteFill, useCurrentFrame } from "remotion";
import { PROMO_THEME } from "../theme";

export function StudioBackdrop() {
  const frame = useCurrentFrame();
  const driftA = Math.sin(frame / 95) * 42;
  const driftB = Math.cos(frame / 110) * 36;
  const driftC = Math.sin(frame / 130 + 1.4) * 28;

  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(155deg, ${PROMO_THEME.bg} 0%, #0b1020 52%, ${PROMO_THEME.bgDeep} 100%)`,
        overflow: "hidden",
      }}
    >
      {/* Slowly drifting radial glow meshes */}
      <div
        style={{
          position: "absolute",
          width: 980,
          height: 980,
          borderRadius: "50%",
          top: -280 + driftA,
          left: -180 + driftB,
          background: `radial-gradient(circle, rgba(16, 185, 129, 0.22) 0%, rgba(16, 185, 129, 0) 68%)`,
          filter: "blur(18px)",
        }}
      />
      <div
        style={{
          position: "absolute",
          width: 1050,
          height: 1050,
          borderRadius: "50%",
          bottom: -340 - driftB,
          right: -220 + driftC,
          background: `radial-gradient(circle, rgba(99, 102, 241, 0.24) 0%, rgba(99, 102, 241, 0) 68%)`,
          filter: "blur(24px)",
        }}
      />
      <div
        style={{
          position: "absolute",
          width: 720,
          height: 720,
          borderRadius: "50%",
          top: "26%",
          left: "44%",
          transform: `translate(-50%, -50%) translateY(${driftC}px)`,
          background: `radial-gradient(circle, rgba(56, 189, 248, 0.1) 0%, rgba(56, 189, 248, 0) 70%)`,
        }}
      />

      {/* Subtle architectural dot grid */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: 0.22,
          backgroundImage:
            "radial-gradient(rgba(255, 255, 255, 0.22) 1px, transparent 1px)",
          backgroundSize: "34px 34px",
        }}
      />

      {/* Soft vignette */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(0,0,0,0.58) 100%)",
        }}
      />
    </AbsoluteFill>
  );
}
