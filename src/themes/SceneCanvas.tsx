import { useEffect, useRef } from "react";
import { useAppearance } from "./appearance";
import { playScene, sceneFPS } from "./sceneMotion";
import type { Theme } from "./registry";

export function SceneCanvas({ theme, animate = true }: { theme: Theme; animate?: boolean }) {
  const { scheme, level, particles, popover } = useAppearance();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void import("./scenes").then(({ scenes }) => {
      if (disposed) return;
      const ctx = el.getContext("2d", { alpha: false });
      if (!ctx) return;
      const draw = scenes[theme.id];
      const colors = theme[scheme];
      const vivid = level === "vivid";
      const fps = animate ? sceneFPS(theme.id, level, popover) : 0;
      const drawParticles = particles && !(popover && theme.id === "sakura" && level !== "still");
      let time = 0;
      const paint = () => {
        if (!el.height || !el.width) return;
        const scale = el.height / 200;
        const w = el.width / scale;
        ctx.save();
        ctx.scale(scale, scale);
        ctx.fillStyle = colors[0];
        ctx.fillRect(0, 0, w, 200);
        draw({ ctx, w, t: time, colors, light: scheme === "light", particles: drawParticles, compact: popover });
        ctx.restore();
      };
      const resize = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        const density = Math.min(popover && fps ? 1.5 : 2, window.devicePixelRatio, 1800 / Math.max(1, width));
        el.width = Math.round(width * density);
        el.height = Math.round(height * density);
        paint();
      });
      resize.observe(el);
      const stop = fps ? playScene(el, fps, popover, (elapsed) => {
        time += elapsed * (vivid ? .001 : .00055);
        paint();
      }) : undefined;
      cleanup = () => { stop?.(); resize.disconnect(); };
    });
    return () => { disposed = true; cleanup?.(); };
  }, [theme, level, scheme, particles, animate, popover]);
  return <canvas ref={canvas} className="theme-canvas" aria-hidden="true" />;
}

export function SceneBanner() {
  const { theme, surfaceVisible } = useAppearance();
  return theme.id === "classic" || !surfaceVisible ? null : <SceneCanvas theme={theme} />;
}
