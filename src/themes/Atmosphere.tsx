import { useEffect, useRef, type CSSProperties } from "react";
import { useAppearance } from "./appearance";
import { popoverParticles } from "./sceneMotion";
import { seed } from "./scenes/paint";

function PointerGlow() {
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = field.current!;
    let frame = 0, x = 0, y = 0;
    const move = (event: PointerEvent) => {
      x = event.clientX;
      y = event.clientY;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        layer.style.transform = `translate3d(${x}px,${y}px,0)`;
        layer.style.opacity = "1";
        frame = 0;
      });
    };
    const hide = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      layer.style.opacity = "0";
    };
    const ripple = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const ring = document.createElement("span");
      ring.className = "theme-ripple";
      ring.style.left = `${event.clientX}px`;
      ring.style.top = `${event.clientY}px`;
      layer.parentElement?.append(ring);
      const animation = ring.animate([{ transform: "scale(.12)", opacity: .88 }, { transform: "scale(1)", opacity: 0 }], 560);
      animation.onfinish = animation.oncancel = () => ring.remove();
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", ripple, { passive: true });
    document.documentElement.addEventListener("pointerleave", hide);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", ripple);
      document.documentElement.removeEventListener("pointerleave", hide);
      window.removeEventListener("blur", hide);
    };
  }, []);
  return <div ref={field} className="theme-pointer" />;
}

export function Atmosphere() {
  const { theme, level, particles, pointer, popover } = useAppearance();
  if (theme.id === "classic" || level === "still") return null;
  const kind = theme.particle;
  const count = popover ? popoverParticles(level) : level === "vivid" ? 32 : 12;
  const rising = kind === "ember" || kind === "bubble";
  return (
    <div className="theme-atmosphere" aria-hidden="true" data-kind={kind}>
      {particles && Array.from({ length: count }, (_, i) => {
        const seconds = (kind === "drop" ? 1.1 : kind === "dash" ? 3.6 : 9) * (1 + seed(i + 62)) * (level === "gentle" ? 2 : 1);
        const style = {
          left: `${popover ? 100 * (i + seed(i)) / count : seed(i) * 108 - 4}%`, "--sway": `${Math.round(seed(i + 81) * 190 - 95)}px`,
          "--twist": `${Math.round(seed(i + 119) * 640 - 320)}deg`, "--scale": .5 + seed(i + 44),
          animationDuration: `${seconds}s`, animationDelay: `-${seconds * seed(i + 3)}s`,
          animationDirection: rising ? "reverse" : "normal",
        } as CSSProperties;
        return <i key={i} style={style}>{kind === "glyph" ? (i % 16).toString(16).toUpperCase() : null}</i>;
      })}
      {pointer && <PointerGlow />}
    </div>
  );
}
