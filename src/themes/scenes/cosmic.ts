import { alpha, dot, frac, glow, line, ramp, seed, shape, stars, tau, type Scene } from "./paint";

export const prism: Scene = ({ ctx, w, t, colors: [base, a, b, c], light, particles }) => {
  const x = w * .49, y = 92 + 6 * Math.sin(t * 1.5);
  const beam = light ? "#7157bf" : "#faffff";
  glow(ctx, x - 50, 130, 280, b, .3);
  glow(ctx, x + 92, 34, 240, c, .25);
  ctx.beginPath();
  for (let i = 0; i < w; i += 20) for (let j = 10; j < 200; j += 20) {
    ctx.moveTo(i + 1, j);
    ctx.arc(i, j, 1, 0, tau);
  }
  ctx.fillStyle = alpha(a, .22);
  ctx.fill();
  if (particles) stars(ctx, w, t, beam, 56);
  const incoming = 126 + 21 * Math.sin(t * .7);
  line(ctx, alpha(a, .35), 12, 0, incoming, x - 33, y);
  line(ctx, beam, 3, 0, incoming, x - 33, y);
  const spectrum = [c, "#498fff", a, b, "#ff8499", "#ffce7d"];
  spectrum.forEach((color, i) => {
    const end = 20 + i * 27 + 17 * Math.sin(t + i * .32);
    const start = y - 10 + i * 4;
    shape(ctx, alpha(color, .22), x + 30, start, w, end - 15, w, end + 15);
    line(ctx, color, 2.5, x - 33, y, x + 30, start, w, end);
    const pos = frac(t * .38 + .19 * i);
    if (particles) dot(ctx, x + 30 + (w - x - 30) * pos, start + (end - start) * pos, 2.7, beam);
  });
  const apex = x + 10 * Math.sin(t * .9);
  const triangle = [apex, y - 75, x + 77, y + 55, x - 77, y + 55, apex, y - 75];
  shape(ctx, ramp(ctx, x - 48, y + 42, 74, -85, alpha(a, .68), alpha(base, .38), alpha(c, .78)), ...triangle);
  shape(ctx, alpha(b, .5), x - 77, y + 55, x + 77, y + 55, x - 28, y - 5);
  line(ctx, alpha(a, .6), 8, ...triangle);
  line(ctx, beam, 2.5, ...triangle);
  line(ctx, beam, 1.2, x + 77, y + 55, x - 28, y - 5, apex, y - 75);
  glow(ctx, x - 34, y, 42, beam, .97);
  glow(ctx, x + 32, y, 32, c, .94);
};

export const solar: Scene = ({ ctx, w, t, colors: [base, a, b, c], light, particles }) => {
  const x = w * .52;
  glow(ctx, x, 119, 308, c, .44);
  glow(ctx, x, 93, 152, b, .86);
  ctx.save();
  ctx.translate(x, 100);
  ctx.rotate(t * .23);
  for (let i = 0; i < 128; i++) {
    const length = 62 + seed(i) * 37 + 9 * Math.sin(2 * t + i);
    ctx.rotate(tau / 128);
    line(ctx, alpha(i % 3 ? a : b, .3 + .4 * seed(i)), 1.6, 51, 0, length, 7);
    if (i % 11 === 0) {
      ctx.beginPath();
      ctx.strokeStyle = alpha(b, .86);
      ctx.lineWidth = 2.2;
      ctx.moveTo(47, 0);
      ctx.bezierCurveTo(length, -22, length + 21, 36, 42, 19);
      ctx.stroke();
    }
  }
  ctx.restore();
  dot(ctx, x, 100, 57, "#ffdf85");
  dot(ctx, x, 100, 53, ramp(ctx, x, 44, 0, 110, "#260f13", "#09070d", "#772a10"));
  glow(ctx, x + 36, 58, 28, "#fff8cf", .98);
  if (!particles) return;
  for (let i = 0; i < 110; i++) {
    const y = 210 - frac(seed(i + 3) + t * (.08 + seed(i) * .18)) * 230;
    const px = w * seed(190 + i) + 16 * Math.sin(t * .9 + i);
    line(ctx, alpha(light ? c : i % 2 ? "#ffbf4d" : "#ff732b", .3 + seed(i) * .62), 1 + seed(i), px, y, px + 3, y - 8 * seed(i));
  }
  glow(ctx, x - 222, 222, 170, base, .65);
};

export const orbit: Scene = ({ ctx, w, t, colors: [base, a, b, c], light, particles }) => {
  const x = w * .5, y = 92;
  glow(ctx, x, 85, 380, b, .41);
  if (particles) {
    stars(ctx, w, t, light ? a : "#ffffff", 146);
    for (let i = 0; i < 44; i++) {
      const r = frac(seed(i) + t * .13);
      const dx = Math.cos(i * 3.8) * w * .64, dy = Math.sin(i * 3.8) * 178;
      line(ctx, alpha(a, r * .7), 1.4, x + dx * r, y + dy * r, x + dx * r * 1.08, y + dy * r * 1.08);
    }
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-.24 + Math.sin(t * .42) * .045);
  const rings = (front: boolean) => {
    for (let i = 0; i < 18; i++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, 108 + i * 4, 18 + i * 1.6, 0, front ? 0 : Math.PI, front ? Math.PI : tau);
      ctx.lineWidth = i % 5 === 0 ? 3 : 1.25;
      ctx.strokeStyle = alpha(i % 3 ? a : c, i === 10 ? .95 : .42);
      ctx.stroke();
    }
  };
  rings(false);
  const planet = ctx.createRadialGradient(-38, -42, 4, 14, 12, 86);
  [c, b, "#323465", "#090d25", a].forEach((v, i) => planet.addColorStop([0, .27, .65, .91, 1][i], v));
  dot(ctx, 0, 0, 69, planet);
  rings(true);
  const angle = t * .82;
  const sx = Math.cos(angle) * 189, sy = Math.sin(angle) * 53;
  if (sy >= 0 || Math.abs(sx) > 70) {
    glow(ctx, sx, sy, 20, a, .87);
    dot(ctx, sx, sy, 6, c);
  }
  ctx.restore();
  dot(ctx, x + 202, 51 + Math.sin(t) * 5, 14, ramp(ctx, x + 185, 32, 22, 32, a, b, base));
};

export const wave: Scene = ({ ctx, w, t, colors: [, a, b, c], particles, compact }) => {
  const step = compact ? 10 : 5;
  const color = ramp(ctx, 0, 0, w, 0, c, b, a, b, c);
  glow(ctx, w * .42, 85, 218, b, .29);
  for (let i = 0; i < 34; i++) {
    const v = i / 34;
    ctx.beginPath();
    for (let x = 0; x < w + step; x += step) {
      const p = x / w * tau;
      const y = 98 + Math.sin(p * 1.75 + t * 1.2 + v * 1.8) * 45 + Math.cos(p * 3.15 - t * .8 + v * 3.6) * 23 + (v - .5) * 56;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.globalAlpha = i % 11 === 0 ? .95 : .37;
    ctx.lineWidth = i % 11 === 0 ? 2.6 : 1.1;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (particles) stars(ctx, w, t, a, 44);
};

export const matrix: Scene = ({ ctx, w, t, colors: [base, a, b, c], light, compact }) => {
  const glyphs = "0123456789abcdef{}<>/[]∆ΣΠΩ";
  const columnWidth = compact ? 22 : 15;
  const rowHeight = compact ? 20 : 16;
  ctx.font = compact ? "bold 18px monospace" : "bold 14px monospace";
  glow(ctx, w / 2, 100, 236, b, .22);
  for (let col = 0; col < w / columnWidth; col++) {
    const head = (seed(col) * 370 + t * (27 + seed(col + 25) * 61)) % 370;
    for (let row = 1; row <= Math.ceil(200 / rowHeight); row++) {
      const y = row * rowHeight;
      const distance = (head - y + 370) % 370;
      if (compact && distance > 182) continue;
      const hot = distance < rowHeight;
      ctx.fillStyle = hot ? (light ? a : "#d8fff1") : alpha(col % 4 ? a : c, Math.max(.09, .77 - distance / 192));
      ctx.fillText(glyphs[Math.floor(seed(87 * col + row + Math.floor(t * 2 + col * .25)) * glyphs.length)], col * columnWidth, y);
    }
  }
  ctx.fillStyle = ramp(ctx, 0, 0, 0, 200, alpha(base, .05), alpha(base, .1), alpha(base, .68));
  ctx.fillRect(0, 0, w, 200);
};
