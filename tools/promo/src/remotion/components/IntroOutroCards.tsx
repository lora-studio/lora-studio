import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { type PromoFormat, PROMO_THEME } from "../theme";

interface IntroOutroProps {
  format: PromoFormat;
}

function BrandGlyph({ size }: { size: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        background: "linear-gradient(135deg, #10b981 0%, #38bdf8 55%, #6366f1 100%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxShadow: "0 20px 60px rgba(16, 185, 129, 0.35)",
      }}
    >
      <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 24 24" fill="none">
        <path
          d="M12 3L20 7.5V16.5L12 21L4 16.5V7.5L12 3Z"
          stroke="#052e16"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path d="M12 12L20 7.5M12 12V21M12 12L4 7.5" stroke="#052e16" strokeWidth="2.2" />
      </svg>
    </div>
  );
}

export function IntroCard({ format }: IntroOutroProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const pop = spring({ frame, fps, config: { damping: 18, stiffness: 120 } });
  const textIn = spring({
    frame: Math.max(0, frame - 10),
    fps,
    config: { damping: 22, stiffness: 110 },
  });
  const fadeOut = interpolate(frame, [82, 105], [1, 0], { extrapolateLeft: "clamp" });

  const isCompact = format !== "landscape";

  return (
    <AbsoluteFill
      style={{
        alignItems: "center",
        justifyContent: "center",
        fontFamily: PROMO_THEME.fontFamily,
        opacity: fadeOut,
        padding: 48,
        textAlign: "center",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: isCompact ? 22 : 26,
        }}
      >
        <div
          style={{
            transform: `scale(${interpolate(pop, [0, 1], [0.7, 1])})`,
            opacity: pop,
          }}
        >
          <BrandGlyph size={isCompact ? 96 : 112} />
        </div>
        <div
          style={{
            transform: `translateY(${interpolate(textIn, [0, 1], [20, 0])}px)`,
            opacity: textIn,
          }}
        >
          <div
            style={{
              fontSize: isCompact ? 70 : 86,
              fontWeight: 800,
              letterSpacing: "-0.04em",
              lineHeight: 1.02,
              color: PROMO_THEME.text,
            }}
          >
            LoRA Studio
          </div>
          <div
            style={{
              marginTop: 14,
              fontSize: isCompact ? 26 : 30,
              fontWeight: 500,
              color: PROMO_THEME.textMuted,
              maxWidth: 760,
            }}
          >
            Local-first workspace for dataset curation &amp; LoRA training
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

export function OutroCard({ format }: IntroOutroProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 20, stiffness: 115 } });
  const isCompact = format !== "landscape";

  return (
    <AbsoluteFill
      style={{
        alignItems: "center",
        justifyContent: "center",
        fontFamily: PROMO_THEME.fontFamily,
        padding: 48,
        textAlign: "center",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 22,
          opacity: enter,
          transform: `translateY(${interpolate(enter, [0, 1], [24, 0])}px)`,
        }}
      >
        <BrandGlyph size={isCompact ? 80 : 92} />
        <div
          style={{
            fontSize: isCompact ? 54 : 64,
            fontWeight: 800,
            letterSpacing: "-0.035em",
            color: PROMO_THEME.text,
            lineHeight: 1.05,
          }}
        >
          Curate. Prepare. Train.
        </div>
        <div
          style={{
            fontSize: isCompact ? 22 : 25,
            color: PROMO_THEME.textMuted,
            maxWidth: 720,
          }}
        >
          Windows · Linux · Headless Cloud GPU · Apple Silicon
        </div>
        <div
          style={{
            marginTop: 10,
            padding: "12px 24px",
            borderRadius: 999,
            border: `1px solid ${PROMO_THEME.borderBright}`,
            background: "rgba(16, 185, 129, 0.14)",
            color: PROMO_THEME.emeraldLight,
            fontSize: isCompact ? 20 : 22,
            fontWeight: 600,
          }}
        >
          github.com/lora-studio/lora-studio
        </div>
      </div>
    </AbsoluteFill>
  );
}
