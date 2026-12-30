import { interpolate, useCurrentFrame } from "remotion";
import { PROMO_THEME } from "../theme";

interface CursorStop {
  frame: number;
  x: number; // normalized 0..1 inside the app viewport
  y: number;
  click?: boolean;
}

interface AnimatedCursorProps {
  stops: CursorStop[];
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function AnimatedCursor({ stops }: AnimatedCursorProps) {
  const frame = useCurrentFrame();
  if (stops.length === 0) return null;

  let x = stops[0].x;
  let y = stops[0].y;
  let clickAge: number | null = null;

  for (let i = 0; i < stops.length; i += 1) {
    const cur = stops[i];
    if (cur.click && frame >= cur.frame && frame <= cur.frame + 28) {
      clickAge = frame - cur.frame;
    }
    const next = stops[i + 1];
    if (!next) {
      if (frame >= cur.frame) {
        x = cur.x;
        y = cur.y;
      }
      break;
    }
    if (frame >= cur.frame && frame <= next.frame) {
      const duration = Math.max(1, next.frame - cur.frame);
      const t = easeInOutCubic((frame - cur.frame) / duration);
      x = cur.x + (next.x - cur.x) * t;
      y = cur.y + (next.y - cur.y) * t;
      break;
    }
    if (frame > next.frame) {
      x = next.x;
      y = next.y;
    }
  }

  const cursorScale =
    clickAge !== null && clickAge < 10
      ? interpolate(clickAge, [0, 4, 10], [1, 0.84, 1], { extrapolateRight: "clamp" })
      : 1;

  const rippleScale =
    clickAge !== null ? interpolate(clickAge, [0, 26], [0.2, 2.2], { extrapolateRight: "clamp" }) : 0;
  const rippleOpacity =
    clickAge !== null ? interpolate(clickAge, [0, 26], [0.85, 0], { extrapolateRight: "clamp" }) : 0;

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 40,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          transform: "translate(-4px, -4px)",
        }}
      >
        {clickAge !== null && (
          <div
            style={{
              position: "absolute",
              left: -18,
              top: -18,
              width: 40,
              height: 40,
              borderRadius: "50%",
              border: `2.5px solid ${PROMO_THEME.emeraldLight}`,
              backgroundColor: "rgba(16, 185, 129, 0.16)",
              transform: `scale(${rippleScale})`,
              opacity: rippleOpacity,
            }}
          />
        )}
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          style={{
            transform: `scale(${cursorScale})`,
            transformOrigin: "4px 4px",
            filter: "drop-shadow(0 4px 10px rgba(0,0,0,0.65))",
          }}
        >
          <path
            d="M4 2.5L20 11.2L12.6 13.1L9.6 20.5L4 2.5Z"
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}
