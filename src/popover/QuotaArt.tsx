import { memo, type CSSProperties } from "react";
import { useAppearance } from "../themes/appearance";
import { seed } from "../themes/scenes/paint";

export const BlossomDrift = memo(function BlossomDrift() {
  const { particles, level } = useAppearance();
  if (!particles) return null;
  return (
    <span className="blossom-drift" aria-hidden="true">
      {Array.from({ length: level === "vivid" ? 9 : 5 }, (_, i) => (
        <i key={i} style={{
          left: (18 + seed(i + 18) * 64) + "%",
          "--drift": (12 + seed(i) * 46) + "px",
          animationDuration: ((level === "vivid" ? 4 : 8) + seed(i + 21) * 3) + "s",
          animationDelay: (-seed(i + 2) * 7) + "s",
        } as CSSProperties} />
      ))}
    </span>
  );
});

function Blossom({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      {[0, 72, 144, 216, 288].map((angle) => (
        <path key={angle} transform={`rotate(${angle})`} d="M0 0Q-6-5-2-10L0-8L2-10Q6-5 0 0" fill="currentColor" />
      ))}
      <circle r="1.6" fill="var(--fx-second)" />
    </g>
  );
}

// Keep the illustration in the flexible space to the right of a pinned reading.
export const QuotaArt = memo(function QuotaArt() {
  const { theme } = useAppearance();
  if (theme.id === "classic") return null;
  return (
    <svg viewBox="0 0 120 40" className="quota-art" aria-hidden="true" fill="none">
      {theme.id === "sakura" ? <>
        <path stroke="var(--fx-second)" strokeWidth="1.4" d="M118 5Q92 14 75 14T41 30M90 13L76 28L64 31M66 16L50 10" />
        <Blossom x={95} y={12} size={.83} /><Blossom x={68} y={18} size={1} />
        <Blossom x={76} y={28} size={.64} /><Blossom x={50} y={10} size={.55} />
        <path fill="var(--fx-third)" d="M29 13Q39 12 36 17Q33 18 29 13M43 30Q50 23 50 29Q48 33 43 30" />
      </> : theme.id === "prism" ? <>
        <path d="M4 26L55 19" stroke="currentColor" />
        <path d="M41 34L59 4L77 34Z" stroke="currentColor" strokeWidth="1.5" fill="var(--accent-soft)" />
        {["var(--fx-third)", "currentColor", "var(--fx-second)"].map((stroke, i) =>
          <path key={stroke} d={`M55 19L116 ${6 + i * 11}`} stroke={stroke} strokeWidth="1.6" />)}
      </> : theme.id === "orbit" || theme.id === "solar" ? <>
        <circle cx="70" cy="20" r="14" fill="var(--accent-soft)" stroke="currentColor" />
        <ellipse cx="70" cy="20" rx="40" ry="6" stroke="var(--fx-third)" transform="rotate(-16 70 20)" />
        <circle cx="42" cy="32" r="3" fill="var(--fx-second)" />
      </> : theme.id === "matrix" ? (
        <path d="M18 31V15H31V23H42V8H57V29H68V20H82V7H96V23H111" stroke="currentColor" strokeWidth="2" strokeDasharray="3 2" />
      ) : (
        [0, 1, 2, 3, 4].map((i) => <path key={i} stroke={i === 2 ? "var(--fx-third)" : "currentColor"}
          d={`M8 ${23 + i * 2}C46 ${26 - i * 13} 63 ${50 + i * 6} 117 ${5 + i * 5}`} />)
      )}
    </svg>
  );
});
