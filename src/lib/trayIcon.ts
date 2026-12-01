import { getPref, setPref } from "./prefs";
import {
  DEFAULT_TRAY_ICON_COLOR,
  resolveTrayColors,
  trayIconSignature,
  type TrayColorSpec,
  type TrayDensity,
  type TrayHealth,
  type TrayIconColor,
  type TrayIconStyle,
} from "./trayIconLogic";

export {
  DEFAULT_TRAY_ICON_COLOR,
  resolveTrayColors,
  trayIconSignature,
  type TrayColorSpec,
  type TrayDensity,
  type TrayHealth,
  type TrayIconColor,
  type TrayIconStyle,
};

export const TRAY_ICON_STYLE_KEY = "trayIconStyle";
export const TRAY_ICON_COLOR_KEY = "trayIconColor";
export const TRAY_DENSITY_KEY = "trayDensity";

const VALID_STYLES: TrayIconStyle[] = ["pulse", "ring", "capsule", "bars", "spark", "dot"];
const VALID_COLORS: TrayIconColor[] = ["auto", "health", "cyan", "gemini", "claude", "amber"];
const VALID_DENSITIES: TrayDensity[] = ["dual", "single", "icon"];

export function trayIconStyle(): TrayIconStyle {
  const raw = getPref<string>(TRAY_ICON_STYLE_KEY, "pulse");
  return VALID_STYLES.includes(raw as TrayIconStyle) ? (raw as TrayIconStyle) : "pulse";
}

export function setTrayIconStyle(style: TrayIconStyle) {
  setPref(TRAY_ICON_STYLE_KEY, style);
}

export function trayIconColor(): TrayIconColor {
  const raw = getPref<string>(TRAY_ICON_COLOR_KEY, DEFAULT_TRAY_ICON_COLOR);
  return VALID_COLORS.includes(raw as TrayIconColor) ? (raw as TrayIconColor) : DEFAULT_TRAY_ICON_COLOR;
}

export function setTrayIconColor(color: TrayIconColor) {
  setPref(TRAY_ICON_COLOR_KEY, color);
}

export function trayDensity(): TrayDensity {
  const raw = getPref<string>(TRAY_DENSITY_KEY, "dual");
  return VALID_DENSITIES.includes(raw as TrayDensity) ? (raw as TrayDensity) : "dual";
}

export function setTrayDensity(density: TrayDensity) {
  setPref(TRAY_DENSITY_KEY, density);
}

export interface RenderTrayIconOptions {
  style: TrayIconStyle;
  color: TrayIconColor;
  remainingPct: number | null;
  health: TrayHealth;
  isLightOs: boolean;
  isMac: boolean;
  /** Optional override for live preview tiles rendered inside light/dark Settings UI. */
  previewColors?: TrayColorSpec;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function strokePulseWave(
  ctx: CanvasRenderingContext2D,
  s: number,
  x0: number,
  x1: number,
  mid: number,
  amp: number,
  lineWidth: number,
  stroke: string | CanvasGradient,
) {
  const span = x1 - x0;
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x0, mid);
  ctx.lineTo(x0 + span * 0.24, mid);
  ctx.lineTo(x0 + span * 0.36, mid - amp * 0.72);
  ctx.lineTo(x0 + span * 0.49, mid + amp * 0.85);
  ctx.lineTo(x0 + span * 0.63, mid - amp);
  ctx.lineTo(x0 + span * 0.76, mid);
  ctx.lineTo(x1, mid);
  ctx.stroke();
  ctx.restore();
  void s;
}

export function drawTrayIcon(
  ctx: CanvasRenderingContext2D,
  size: number,
  opts: RenderTrayIconOptions,
): TrayColorSpec {
  const colors = opts.previewColors ?? resolveTrayColors(opts.color, opts.health, opts.isLightOs, opts.isMac);
  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, colors.primary);
  grad.addColorStop(1, colors.secondary);
  const paint: string | CanvasGradient = colors.primary === colors.secondary ? colors.primary : grad;
  const cx = size / 2;
  const cy = size / 2;

  switch (opts.style) {
    case "pulse": {
      strokePulseWave(ctx, size, size * 0.1, size * 0.9, cy, size * 0.28, size * 0.095, paint);
      break;
    }

    case "ring": {
      const r = size * 0.35;
      const lw = size * 0.105;
      ctx.save();
      ctx.globalAlpha = colors.isTemplate ? 0.28 : 0.22;
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const pct = opts.remainingPct != null && Number.isFinite(opts.remainingPct)
        ? Math.min(100, Math.max(0, opts.remainingPct))
        : 72;
      const sweep = (Math.max(4, pct) / 100) * Math.PI * 2;
      ctx.save();
      ctx.strokeStyle = paint;
      ctx.lineWidth = lw;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + sweep);
      ctx.stroke();

      ctx.fillStyle = paint;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.095, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }

    case "capsule": {
      const pad = size * 0.12;
      const box = size - pad * 2;
      ctx.save();
      roundRectPath(ctx, pad, pad, box, box, size * 0.24);
      ctx.fillStyle = paint;
      ctx.fill();

      ctx.globalCompositeOperation = "destination-out";
      strokePulseWave(ctx, size, pad + box * 0.16, pad + box * 0.84, cy, box * 0.25, size * 0.085, "#000");
      ctx.restore();
      break;
    }

    case "bars": {
      const heights = [0.42, 0.88, 0.60, 0.76];
      const barW = size * 0.12;
      const gap = size * 0.08;
      const totalW = heights.length * barW + (heights.length - 1) * gap;
      const startX = (size - totalW) / 2;
      const bottomY = size * 0.83;
      const maxH = size * 0.66;
      ctx.save();
      ctx.fillStyle = paint;
      heights.forEach((ratio, idx) => {
        const h = maxH * ratio;
        roundRectPath(ctx, startX + idx * (barW + gap), bottomY - h, barW, h, barW / 2);
        ctx.fill();
      });
      ctx.restore();
      break;
    }

    case "spark": {
      const sx = size * 0.44;
      const sy = size * 0.54;
      const outer = size * 0.34;
      const inner = outer * 0.28;
      ctx.save();
      ctx.fillStyle = paint;
      ctx.beginPath();
      ctx.moveTo(sx, sy - outer);
      ctx.quadraticCurveTo(sx + inner * 0.35, sy - inner * 0.35, sx + outer, sy);
      ctx.quadraticCurveTo(sx + inner * 0.35, sy + inner * 0.35, sx, sy + outer);
      ctx.quadraticCurveTo(sx - inner * 0.35, sy + inner * 0.35, sx - outer, sy);
      ctx.quadraticCurveTo(sx - inner * 0.35, sy - inner * 0.35, sx, sy - outer);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.arc(size * 0.78, size * 0.24, size * 0.085, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }

    case "dot": {
      ctx.save();
      ctx.globalAlpha = colors.isTemplate ? 0.30 : 0.24;
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = size * 0.095;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.33, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.fillStyle = paint;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.19, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
  }

  return colors;
}

export async function renderTrayIconPng(
  opts: RenderTrayIconOptions,
  size = 44,
): Promise<{ pngBytes: number[]; isTemplate: boolean }> {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d unavailable");
  const colors = drawTrayIcon(ctx, size, opts);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("tray icon toBlob failed"))), "image/png");
  });
  const pngBytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
  return { pngBytes, isTemplate: colors.isTemplate };
}

export function renderTrayIconDataUrl(opts: RenderTrayIconOptions, size = 44): string {
  if (typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  drawTrayIcon(ctx, size, opts);
  return canvas.toDataURL("image/png");
}
