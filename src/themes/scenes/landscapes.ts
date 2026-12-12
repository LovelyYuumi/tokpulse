import { alpha, dot, frac, glow, line, ramp, ridge, seed, shape, stars, tau, type Scene } from "./paint";

export const aurora: Scene = ({ ctx, w, t, colors: [base, a, b, c], light, particles }) => {
  if (particles) stars(ctx, w, t, light ? b : "#f2ffff", 84);
  for (let layer = 0; layer < 3; layer++) {
    const tint = [c, b, a][layer];
    const curtain = ramp(ctx, 0, -108, 0, 108, alpha(tint, 0), alpha(tint, .24), alpha(tint, .75));
    ctx.beginPath();
    const transform = ctx.getTransform();
    ctx.fillStyle = curtain;
    for (let x = 0; x < w + 4; x += 3) {
      const s = x / w;
      const y = 52 + layer * 15 + Math.sin(8 * s + .7 * t + layer) * 22 + Math.cos(17 * s - .51 * t + layer) * 16;
      ctx.lineTo(x, y);
      ctx.transform(1, 0, -.22, .72 + seed(x) * .43, x, y);
      ctx.fillRect(-1, -108, 3.4, 108);
      ctx.setTransform(transform);
    }
    ctx.strokeStyle = alpha(tint, .9);
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  glow(ctx, w * .65, 120, 137, a, .42);
  ridge(ctx, w, 137, 17, alpha(b, .44), 4);
  ridge(ctx, w, 155, 78, light ? "#67939d" : "#123447", 7);
  ridge(ctx, w, 177, 5, light ? "#315a71" : base, 5);
};

export const synth: Scene = ({ ctx, w, t, colors: [base, a, b, c], particles }) => {
  const x = w / 2;
  ctx.fillStyle = ramp(ctx, 0, 0, 0, 155, base, alpha(b, .56), "#f65899");
  ctx.fillRect(0, 0, w, 155);
  if (particles) stars(ctx, w, t, "#fff7dd", 56);
  glow(ctx, x, 78, 156, "#ff7433", .82);
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, 80, 65, 0, tau);
  ctx.clip();
  ctx.fillStyle = ramp(ctx, 0, 15, 0, 120, "#fff4a8", "#ff9453", "#ff3ca9");
  ctx.fillRect(x - 65, 12, 130, 55);
  for (let i = 0; i < 9; i++) ctx.fillRect(x - 66, 68 + i * 9, 132, 8 - i * .78);
  ctx.restore();
  for (let i = 0; i < w; i += 19) {
    const y = 127 - Math.min(1, Math.abs(i - x) / 144) * (14 + 67 * seed(i));
    ctx.fillStyle = "#171333";
    ctx.fillRect(i, y, 20, 141 - y);
    line(ctx, alpha(c, .8), 1.4, i, y + 17, i, y, i + 18, y);
    for (let j = 0; j < 10; j++) {
      if (seed(i + j * 3) > .4) {
        ctx.fillStyle = alpha(j % 2 ? "#60f5ff" : "#ff58c1", .55 + .4 * Math.sin(t * 2 + i + j));
        ctx.fillRect(i + 4 + 5 * (j % 3), y + 6 + j * 5, 3, 2);
      }
    }
  }
  ctx.fillStyle = "#150e33";
  ctx.fillRect(0, 137, w, 63);
  for (let i = -20; i <= 20; i++) line(ctx, "#ad57fb", 1.25, x + i * 16, 137, x + i * 83, 200);
  for (let i = 0; i < 8; i++) {
    const y = 137 + 68 * Math.pow((i + frac(t * 1.45)) / 8, 2);
    line(ctx, alpha(a, .85), 1.5, 0, y, w, y);
  }
  line(ctx, "#ff79bb", 2, 0, 137, w, 137);
};

export const sakura: Scene = ({ ctx, w, t, colors: [base, a, b, c], light, particles }) => {
  const petal = light ? "#f583ab" : "#ffa9cd";
  const twig = light ? "#673453" : "#713359";
  glow(ctx, w * .55, 120, 245, c, .33);
  glow(ctx, w * .36, 68, 155, b, .35);
  dot(ctx, w * .56, 84, 52, light ? "#fffcf6" : "#ffe7e9");
  ridge(ctx, w, 169, 91, alpha(c, .37), 2);
  ridge(ctx, w, 195, 26, alpha(a, .58), 3);
  for (const side of [1, -1]) {
    ctx.save();
    ctx.translate(side < 0 ? w : 0, side < 0 ? -27 : 7);
    ctx.scale(side, 1);
    const span = w * .47;
    line(ctx, twig, 8, -8, 0, span * .24, 37, span * .55, 42, span * .87, 84);
    for (let j = 0; j < 14; j++) {
      const u = j / 17;
      const x = span * u;
      const y = u < .24 ? u * 153 : u < .55 ? 37 + (u - .24) * 16 : 42 + (u - .55) * 130;
      const dx = span * (.05 + .12 * seed(j)), dy = j % 2 ? 22 + seed(j + 11) * 47 : -44;
      line(ctx, twig, 2.7, x, y, x + dx * .35, y + dy * .72, x + dx, y + dy);
      for (let k = 0; k < 4; k++) {
        const i = j * 4 + k;
        ctx.save();
        ctx.translate(x + dx + 42 * (seed(i + 45) - .5), y + dy + 36 * (seed(i) - .5));
        ctx.rotate(i + .23 * Math.sin(t + i));
        const r = 3 + seed(i + 13) * 6;
        ctx.fillStyle = [petal, "#ffdae6", "#fff3ed", "#fd78aa"][i % 4];
        for (let n = 0; n < 5; n++) {
          ctx.rotate(tau / 5);
          ctx.beginPath();
          ctx.ellipse(0, r * .75, r * .55, r * .9, 0, 0, tau);
          ctx.fill();
        }
        dot(ctx, 0, 0, r * .32, "#dd557c");
        ctx.restore();
      }
    }
    ctx.restore();
  }
  if (particles) for (let i = 1; i < 32; i++) {
    const x = seed(i) * w + 34 * Math.sin(t + i), y = frac(seed(i + 30) + t * .16) * 218 - 8;
    ctx.fillStyle = i % 2 ? petal : alpha(a, .76);
    ctx.beginPath();
    ctx.ellipse(x, y, 6, 1.3 + Math.abs(Math.sin(i + t)) * 2, i + t, 0, tau);
    ctx.fill();
  }
  ctx.fillStyle = ramp(ctx, 0, 150, 0, 50, alpha(base, 0), alpha(base, .62));
  ctx.fillRect(0, 150, w, 50);
};

export const ink: Scene = ({ ctx, w, t, colors: [base, a, b, c], light }) => {
  const x = w * .49;
  glow(ctx, x, 78, 135, c, .27);
  dot(ctx, x, 71, 41, light ? "#d96041" : c);
  for (let i = 0; i < 5; i++) {
    ridge(ctx, w, 102 + i * 21, i * 105 + 14 * Math.sin(t * .22 + i),
      ramp(ctx, 0, 65 + i * 19, 0, 75, alpha(i % 2 ? a : b, .45 + i * .1), base), 3);
  }
  for (let i = 0; i < 7; i++) {
    const px = x - 127 + i * 18 + Math.sin(t * .34) * 59;
    const y = 62 + 26 * Math.sin(i * .8 + t * .55);
    const dy = 5 * Math.cos(t * 3.7 + i * .6);
    line(ctx, light ? "#183135" : "#e5fff7", 2.1, px - 8, y - dy, px, y + 2, px + 8, y - dy);
  }
};

export const storm: Scene = ({ ctx, w, t, colors: [base, a, b, c], light, particles }) => {
  for (let i = 0; i < 16; i++) {
    glow(ctx, (seed(i) * w + t * 7) % (w + 160) - 80, seed(i + 11) * 83, 96 + seed(i) * 77, i % 2 ? b : a, .29);
  }
  const phase = Math.floor(t / 2.8);
  const energy = .57 + .43 * Math.cos(t * tau / 2.8);
  for (let j = 0; j < 3; j++) {
    const x = w * (.24 + j * .26 + .085 * Math.sin(phase + j));
    let px = x, py = -4;
    const bolt = [px, py];
    for (let i = 1; i < 17; i++) {
      px += (seed(i + 21 * j + phase * 57) - .5) * 53;
      py += 11;
      bolt.push(px, py);
      if (i % 4 === 0) line(ctx, alpha(c, energy * .8), 1.3, px, py, px + 29, py + 9, px + 21, py + 12, px + 54, py + 32);
    }
    const strength = j === 1 ? .52 + .48 * energy : .14 + .52 * energy;
    glow(ctx, x, 75, 124, b, strength * .4);
    line(ctx, alpha(b, strength * .28), 13, ...bolt);
    line(ctx, alpha(c, strength * .67), 5, ...bolt);
    line(ctx, alpha(light ? a : "#ffffff", strength), 2, ...bolt);
  }
  ridge(ctx, w, 167, 9, base, 8);
  if (particles) for (let i = 0; i < 110; i++) {
    const y = frac(seed(i) + t * .89) * 225;
    const x = seed(i + 110) * w - y * .28;
    line(ctx, alpha(a, .39), 1.2, x, y, x + 4, y - 15);
  }
};

export const abyss: Scene = ({ ctx, w, t, colors: [, a, b, c], light, particles }) => {
  const shaft = ramp(ctx, 0, 0, 0, 200, alpha(a, .28), alpha(a, 0));
  for (let j = 0; j < 8; j++) {
    const x = w * seed(j) + Math.sin(t * .36 + j) * 50;
    shape(ctx, shaft, x, 0, x + 35, 0, x - 45, 200, x - 164, 200);
  }
  for (const [u, size, v, tint] of [[.23, .62, 81, b], [.76, .65, 87, c], [.49, 1.12, 54, a]] as const) {
    const phase = t * 1.6 + u * 18;
    const x = w * u + Math.sin(phase / 4) * 24, y = v + Math.sin(phase) * 11;
    glow(ctx, x, y + 10, size * 120, tint, .53);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    for (let j = -7; j <= 7; j++) {
      ctx.beginPath();
      for (let i = 0; i < 90 + seed(j) * 45; i += 3) ctx.lineTo(
        j * 4.5 + i * .17 + Math.sin(i / 15 - phase + j * .31) * (2 + i * .13), i + 17);
      ctx.strokeStyle = ramp(ctx, 0, 10, 0, 145, tint, alpha(j % 2 ? b : c, .8), alpha(a, .04));
      ctx.lineWidth = j % 3 ? 1.4 : 2.7;
      ctx.stroke();
    }
    ctx.scale(1 + .1 * Math.sin(phase), 1 - .1 * Math.sin(phase));
    ctx.beginPath();
    ctx.ellipse(0, 14, 48, 45, 0, Math.PI, tau);
    ctx.bezierCurveTo(28, 34, -28, 34, -48, 14);
    ctx.fillStyle = ramp(ctx, 0, -31, 0, 61, tint, alpha(b, .58), alpha(tint, .42));
    ctx.fill();
    ctx.strokeStyle = light ? tint : "#d9ffff";
    ctx.lineWidth = 2;
    ctx.stroke();
    for (let j = -2; j <= 2; j++) {
      ctx.beginPath();
      ctx.moveTo(0, -30);
      ctx.quadraticCurveTo(j * 21, -17, j * 18, 22 - j * j);
      ctx.strokeStyle = alpha(tint, .84);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (particles) for (let i = 1; i < 50; i++) {
    ctx.beginPath();
    ctx.arc(seed(i) * w, 210 - frac(seed(i + 81) + t * .1) * 224, seed(i + 5) * 5, 0, tau);
    ctx.strokeStyle = alpha(a, .59);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
};
