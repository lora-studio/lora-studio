import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { type PromoFormat, PROMO_THEME, SCENE_DURATIONS_FRAMES } from "../theme";

interface IntroOutroProps {
  format: PromoFormat;
}

/** Authentic LoRA Studio mark matching apps/web/src/components/BrandMark.tsx. */
function BrandMark({ size }: { size: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ls-mark-bg" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1B2018" />
          <stop offset="100%" stopColor="#0E110D" />
        </linearGradient>
        <linearGradient
          id="ls-mark-lime"
          x1="14"
          y1="14"
          x2="50"
          y2="50"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#B6FF1A" />
          <stop offset="100%" stopColor="#76C900" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="14"
        fill="url(#ls-mark-bg)"
        stroke="#2C3626"
        strokeWidth="2"
      />
      <path
        d="M18 33V22C18 19.7909 19.7909 18 22 18H33"
        stroke="url(#ls-mark-lime)"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M46 31V42C46 44.2091 44.2091 46 42 46H31"
        stroke="#E8F3DC"
        strokeOpacity="0.9"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="26.5"
        y="26.5"
        width="11"
        height="11"
        rx="2.5"
        transform="rotate(45 32 32)"
        fill="url(#ls-mark-lime)"
      />
    </svg>
  );
}

function MatteBackground() {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: PROMO_THEME.introBg,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(ellipse 56% 42% at 50% 0%, rgba(255, 255, 255, 0.04) 0%, rgba(255, 255, 255, 0) 70%)",
        }}
      />
    </AbsoluteFill>
  );
}

export function IntroCard({ format }: IntroOutroProps) {
  const frame = useCurrentFrame();
  const duration = SCENE_DURATIONS_FRAMES.intro;
  const isCompact = format !== "landscape";

  const fadeIn = interpolate(frame, [0, 14], [0, 1], { extrapolateRight: "clamp" });
  const fadeOut = interpolate(frame, [duration - 14, duration], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const translateY = interpolate(frame, [0, 18], [6, 0], { extrapolateRight: "clamp" });
  const opacity = fadeIn * fadeOut;

  return (
    <AbsoluteFill>
      <MatteBackground />
      <AbsoluteFill
        style={{
          alignItems: "center",
          justifyContent: "center",
          fontFamily: PROMO_THEME.fontSans,
          opacity,
          transform: `translateY(${translateY}px)`,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: isCompact ? 18 : 20,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: isCompact ? 14 : 16 }}>
            <BrandMark size={isCompact ? 40 : 44} />
            <span
              style={{
                fontSize: isCompact ? 42 : 48,
                fontWeight: 600,
                letterSpacing: "-0.04em",
                lineHeight: 1,
                color: PROMO_THEME.text,
              }}
            >
              lora-studio
            </span>
          </div>
          <span
            style={{
              fontFamily: PROMO_THEME.fontMono,
              fontSize: isCompact ? 15 : 16,
              fontWeight: 400,
              letterSpacing: "0.01em",
              color: PROMO_THEME.textMuted,
            }}
          >
            Dataset curation &amp; training
          </span>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

export function OutroCard({ format }: IntroOutroProps) {
  const frame = useCurrentFrame();
  const isCompact = format !== "landscape";

  const fadeIn = interpolate(frame, [0, 16], [0, 1], { extrapolateRight: "clamp" });
  const translateY = interpolate(frame, [0, 20], [6, 0], { extrapolateRight: "clamp" });

  return (
    <AbsoluteFill>
      <MatteBackground />
      <AbsoluteFill
        style={{
          alignItems: "center",
          justifyContent: "center",
          fontFamily: PROMO_THEME.fontSans,
          opacity: fadeIn,
          transform: `translateY(${translateY}px)`,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 16,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <BrandMark size={isCompact ? 32 : 36} />
            <span
              style={{
                fontSize: isCompact ? 32 : 36,
                fontWeight: 600,
                letterSpacing: "-0.035em",
                lineHeight: 1,
                color: PROMO_THEME.text,
              }}
            >
              lora-studio
            </span>
          </div>
          <span
            style={{
              fontFamily: PROMO_THEME.fontMono,
              fontSize: isCompact ? 14 : 15,
              color: PROMO_THEME.textDim,
              letterSpacing: "0.01em",
            }}
          >
            github.com/lora-studio/lora-studio
          </span>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
