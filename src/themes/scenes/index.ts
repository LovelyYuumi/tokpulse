import type { ThemeId } from "../registry";
import { matrix, orbit, prism, solar, wave } from "./cosmic";
import { abyss, aurora, ink, sakura, storm, synth } from "./landscapes";
import { alpha, line, type Scene } from "./paint";

const classic: Scene = ({ ctx, colors: [, a], w }) => {
  for (let i = 0; i < w; i += 24) line(ctx, alpha(a, .12), 1, i, 0, i, 200);
  for (let i = 4; i < 200; i += 24) line(ctx, alpha(a, .12), 1, 0, i, w, i);
  ctx.lineJoin = "round";
  ctx.translate(w * .5, 100);
  line(ctx, a, 7, -147, 0, -63, 0, -40, -49, -9, 54, 27, -67, 52, 0, 147, 0);
};

export const scenes = {
  classic, prism, aurora, solar, sakura, synth, orbit, abyss, matrix, ink, storm, wave,
} satisfies Record<ThemeId, Scene>;
