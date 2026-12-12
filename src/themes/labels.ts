import { L } from "../lib/i18n";
import type { ThemeId } from "./registry";

export const names = {
  classic: () => L("经典脉刻"),
  prism: () => L("黑曜棱镜"),
  aurora: () => L("极光雪境"),
  solar: () => L("熔金日冕"),
  sakura: () => L("樱吹雪"),
  synth: () => L("霓虹夜航"),
  orbit: () => L("星环跃迁"),
  abyss: () => L("深海水母"),
  matrix: () => L("翡翠矩阵"),
  ink: () => L("云山飞鸟"),
  storm: () => L("雷霆风暴"),
  wave: () => L("流彩声浪"),
} satisfies Record<ThemeId, () => string>;
