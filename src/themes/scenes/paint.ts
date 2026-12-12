import type { Palette } from "../registry";

export type Brush = string | CanvasGradient;
export type Context = CanvasRenderingContext2D;
export type Scene = (frame: {
  ctx: Context; w: number; t: number; colors: Palette; light: boolean; particles: boolean; compact?: boolean;
}) => void;

// All illustrations have a 200-unit horizon. Deterministic noise keeps still previews identical to frame zero.
export const tau = Math.PI * 2;
export const frac = (x: number) => x - Math.floor(x);
export const seed = (n: number) => frac(Math.sin(n * 17.241 + 43.28) * 13547.67);
export const alpha = (color: string, amount: number) =>
  color + Math.round(Math.max(0, Math.min(1, amount)) * 255).toString(16).padStart(2, "0");

export function ramp(ctx: Context, x: number, y: number, dx: number, dy: number, ...stops: string[]) {
  const g = ctx.createLinearGradient(x, y, x + dx, y + dy);
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
  return g;
}

export function dot(ctx: Context, x: number, y: number, r: number, color: Brush) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, tau);
  ctx.fill();
}

export function glow(ctx: Context, x: number, y: number, radius: number, color: string, opacity: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, alpha(color, opacity));
  g.addColorStop(.34, alpha(color, opacity * .48));
  g.addColorStop(1, alpha(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
}

export function line(ctx: Context, color: Brush, width: number, ...points: number[]) {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

export function shape(ctx: Context, color: Brush, ...points: number[]) {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

export function stars(ctx: Context, w: number, t: number, color: string, count = 96) {
  for (let i = 0; i < count; i++) {
    const x = w * seed(i), y = seed(i + 720) * 200;
    const a = .52 + .43 * Math.cos(t * (1 + seed(i)) + i * 2);
    const r = .4 + seed(i + 420) * 1.4;
    dot(ctx, x, y, r, alpha(color, a));
    if (i % 14 === 0) {
      const c = alpha(color, a * .6);
      line(ctx, c, 1, x - 5, y, x + 5, y);
      line(ctx, c, 1, x, y - 6, x, y + 6);
    }
  }
}

export function ridge(ctx: Context, w: number, y: number, phase: number, tint: Brush, roughness: number) {
  ctx.beginPath();
  ctx.moveTo(0, 202);
  for (let x = 0; x <= w + 4; x += 4) {
    const u = x + phase;
    const height = Math.sin(u * .022) * 18 + Math.sin(u * .049 + 4) * 7 + Math.sin(u * .123) * roughness + seed(x) * roughness;
    ctx.lineTo(x, y + height);
  }
  ctx.lineTo(w + 4, 202);
  ctx.fillStyle = tint;
  ctx.fill();
}
