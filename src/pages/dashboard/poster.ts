import * as Fmt from "../../lib/fmt";
import { L } from "../../lib/i18n";
import type { AnnualStats } from "./insights";

/** Draw from aggregated counts only. The preview itself is the source for the clipboard and PNG export. */
export function drawPoster(
  canvas: HTMLCanvasElement,
  stats: AnnualStats,
  options?: { spendLabel?: string | null },
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const style = getComputedStyle(canvas);
  const css = (key: string) => style.getPropertyValue("--" + key).trim();
  const ink = css("text-primary");
  const muted = css("text-secondary");
  const accent = css("accent");
  const sans = css("sans");
  const display = css("display");
  ctx.save();
  const paper = ctx.createLinearGradient(0, 0, 1080, 1350);
  paper.addColorStop(0, css("bg-panel"));
  paper.addColorStop(1, css("bg-root"));
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 1080, 1350);
  const spectrum = ctx.createLinearGradient(120, 315, 900, 950);
  spectrum.addColorStop(0, accent);
  spectrum.addColorStop(0.56, css("report-blue"));
  spectrum.addColorStop(1, css("report-violet"));

  function label(value: string, x: number, y: number, size: number, color: string | CanvasGradient,
    weight = 500, align: CanvasTextAlign = "center", font = sans, width = 920) {
    if (!ctx) return;
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, width);
  }

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 7;
  ctx.strokeStyle = accent;
  ctx.beginPath();
  ctx.moveTo(64, 92);
  for (const [x, y] of [[79, 92], [87, 74], [99, 114], [109, 66], [118, 92], [136, 92]]) ctx.lineTo(x, y);
  ctx.stroke();
  label("TokPulse", 154, 108, 52, ink, 700, "left", display);
  label(String(stats.year), 1014, 112, 74, accent, 700, "right", display);
  label(L("年度开发报告"), 66, 162, 32, muted, 550, "left");

  const x = 540, y = 641;
  const arc = (i: number) => Math.PI * (2 * i / stats.days.length - 0.5);
  function ray(angle: number, inner: number, outer: number, width: number, stroke: string | CanvasGradient) {
    if (!ctx) return;
    ctx.beginPath();
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.moveTo(x + inner * Math.cos(angle), y + inner * Math.sin(angle));
    ctx.lineTo(x + outer * Math.cos(angle), y + outer * Math.sin(angle));
    ctx.stroke();
  }
  for (const r of [220, 300, 380]) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = css("border-strong");
    ctx.stroke();
  }
  stats.days.forEach((tokens, i) => {
    const angle = arc(i);
    ray(angle, 396, 402, 2, muted);
    if (!tokens) return;
    const height = 16 + 150 * Math.sqrt(tokens / stats.peakTokens);
    ray(angle, 226, 226 + height, 2.8, spectrum);
  });
  const jan = Date.UTC(stats.year, 0, 1);
  for (let month = 0; month < 12; month++) {
    const angle = arc((Date.UTC(stats.year, month, 1) - jan) / 86_400_000);
    ray(angle, 392, 411, 4, ink);
    label(String(month + 1).padStart(2, "0"), x + 441 * Math.cos(angle), y + 441 * Math.sin(angle) + 9, 26, muted, 600);
  }
  label(L("累计 Token"), x, y - 67, 32, muted);
  label(Fmt.human(stats.total), x, y + 40, 110, spectrum, 700, "center", display, 366);
  label(Fmt.grouped(stats.total), x, y + 101, 29, ink, 500, "center", sans, 338);

  ctx.fillStyle = css("border-strong");
  ctx.fillRect(65, 1134, 950, 2);
  const items = [[L("活跃天数"), L("%@ 天", stats.active)], [L("最长连续"), L("%@ 天", stats.streak)], [L("用量峰值日"), stats.peakDate.slice(5)]];
  items.forEach(([name, value], i) => {
    const cx = 212 + 328 * i;
    label(name, cx, 1200, 29, muted, 500, "center", sans, 294);
    label(value, cx, 1272, 49, ink, 700, "center", display, 294);
  });
  const spendLabel = options?.spendLabel?.trim();
  if (spendLabel) {
    label(spendLabel, x, 1320, 22, muted, 500, "center", sans, 920);
  }
  ctx.restore();
}
