import type { CSSProperties } from "react";

const SPARKS = [
  [15, 26], [34, 68], [62, 23], [86, 57],
] as const;

export function PrismBackdrop() {
  return (
    <div className="pop-prism-backdrop" aria-hidden="true">
      <div className="pop-prism-halo" />
      <div className="pop-prism-graticule" />
      <div className="pop-prism-ignition" />
    </div>
  );
}

export function QuotaPrism({ remaining, lite }: { remaining: number; lite: boolean }) {
  return (
    <div className="pop-prism-track" aria-hidden="true" style={{ "--quota-level": `${remaining}%` } as CSSProperties}>
      <div className="pop-prism-fill">
        {!lite && (
          <>
            <div className="pop-prism-stripes" />
            <div key={remaining} className="pop-prism-sheen" />
            {SPARKS.map(([x, y]) => (
              <i key={x} className="pop-prism-spark" style={{ left: `${x}%`, top: `${y}%` }} />
            ))}
          </>
        )}
      </div>
      <div className="pop-prism-ticks" />
      <div className="pop-prism-bead" />
    </div>
  );
}
