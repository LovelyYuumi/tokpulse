import type { Motion, ThemeId } from "./registry.ts";

export function sceneFPS(theme: ThemeId, level: Motion, popover: boolean) {
  if (level === "still" || theme === "classic") return 0;
  if (!popover) return level === "vivid" ? 30 : 15;
  // These landscapes use a single painting with composited petals or light curtains.
  if (theme === "sakura" || theme === "aurora") return 0;
  if (theme === "matrix") return level === "vivid" ? 12 : 8;
  return level === "vivid" ? 20 : 12;
}

export function popoverParticles(level: Motion) {
  return level === "still" ? 0 : level === "gentle" ? 5 : 10;
}

// A popover scene runs briefly on open and on deliberate interactions, with no idle polling.
export function playScene(el: HTMLCanvasElement, fps: number, popover: boolean, paint: (elapsed: number) => void) {
  let frame = 0, timer = 0, last = 0;
  let visible = false;
  let until = Infinity;
  function tick(now: number) {
    frame = 0;
    if (now >= until || document.hidden) {
      last = 0;
      return;
    }
    if (last) paint(Math.min(100, now - last));
    last = now;
    timer = window.setTimeout(() => {
      timer = 0;
      frame = requestAnimationFrame(tick);
    }, 1000 / fps - 6);
  }
  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame = timer = last = 0;
  }
  function wake() {
    if (!visible || document.hidden) return stop();
    if (popover) until = performance.now() + 6000;
    if (!frame && !timer) frame = requestAnimationFrame(tick);
  }
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  });
  observer.observe(el);
  document.addEventListener("visibilitychange", wake);
  if (popover) {
    window.addEventListener("pointerdown", wake, { passive: true });
    window.addEventListener("keydown", wake);
  }
  return () => {
    stop();
    observer.disconnect();
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("pointerdown", wake);
    window.removeEventListener("keydown", wake);
  };
}
