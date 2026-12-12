import { useState } from "react";
import { L } from "../../lib/i18n";
import { setPref, usePref } from "../../lib/prefs";
import { selectedThemeMode, setThemeMode, type ThemeMode } from "../../lib/themeMode";
import { LITE_EFFECTS_KEY, MOTION, PARTICLES, POINTER, THEME_ID, useAppearance } from "../../themes/appearance";
import { names } from "../../themes/labels";
import { themes, type Motion, type ThemeId } from "../../themes/registry";
import { SceneCanvas } from "../../themes/SceneCanvas";
import { HelpLabel } from "../../ui/Tooltip";
import { Icon } from "../../ui/Icon";
import { Note, Segmented, Switch } from "./controls";
import "./themeGallery.css";

export function SchemePicker() {
  return <Segmented<ThemeMode>
    label={L("主题配色")} value={selectedThemeMode()} onChange={setThemeMode}
    options={[
      { value: "dark", label: L("深色") },
      { value: "light", label: L("浅色") },
      { value: "system", label: L("跟随系统") },
    ]}
  />;
}

function ThemeSwitch({ label, help, on, onChange }: {
  label: string; help: string; on: boolean; onChange: (value: boolean) => void;
}) {
  return (
    <span>
      <HelpLabel label={label} help={help} />
      <Switch label={label} on={on} onChange={onChange} />
    </span>
  );
}

export function ThemeGallery() {
  const { theme, scheme, motion, particles, pointer, reduced, level } = useAppearance();
  const [lite, setLite] = usePref(LITE_EFFECTS_KEY, false);
  const [hover, setHover] = useState<ThemeId | null>(null);
  const [focus, setFocus] = useState<ThemeId | null>(null);
  const active = hover ?? focus ?? theme.id;
  return (
    <div className="theme-gallery">
      <div className="theme-options">
        <div><h3>{L("主题配色")}</h3><SchemePicker /></div>
        <div>
          <h3><HelpLabel label={L("动效强度")}
            help={L("静态保留主题画面，轻柔会放慢动画、减少粒子，绚丽的动感最强。系统开启减少动态效果时，所有主题都保持静态。")} /></h3>
          <Segmented<Motion> label={L("动效强度")} value={motion} onChange={(value) => setPref(MOTION, value)}
            options={[
              { value: "still", label: L("静态") },
              { value: "gentle", label: L("轻柔") },
              { value: "vivid", label: L("绚丽") },
            ]} />
        </div>
      </div>
      <fieldset className="theme-grid" onMouseLeave={() => setHover(null)}>
        <legend>{L("选择主题")}</legend>
        {themes.map((item) => (
          <label key={item.id} className="theme-tile" data-selected={theme.id === item.id}
            onMouseEnter={() => setHover(item.id)} onFocus={() => setFocus(item.id)} onBlur={() => setFocus(null)}>
            <input type="radio" name="tokpulse-palette" value={item.id} checked={theme.id === item.id}
              onChange={() => setPref(THEME_ID, item.id)} />
            <SceneCanvas theme={item} animate={active === item.id} />
            <span className="theme-caption">
              {names[item.id]()}
              <span className="theme-swatches" aria-hidden="true">
                {item[scheme].slice(1).map((color) => <i key={color} style={{ background: color }} />)}
              </span>
            </span>
            {theme.id === item.id && <span className="theme-check"><Icon name="checkmark" size={13} strokeWidth={3} /></span>}
          </label>
        ))}
      </fieldset>
      <div className="theme-toggles">
        <ThemeSwitch label={L("飘浮粒子")} on={particles} onChange={(on) => setPref(PARTICLES, on)}
          help={L("让花瓣、星点等随主题飘动。想看清数字又保留背景动画，可以只关掉这一项。")} />
        <ThemeSwitch label={L("鼠标追光与点击涟漪")} on={pointer} onChange={(on) => setPref(POINTER, on)}
          help={L("移动鼠标时，光晕会跟随指针。点击时，落点会泛起一圈涟漪。关闭后仍可保留飘浮粒子。")} />
        <ThemeSwitch label={L("弹窗轻量模式")} on={lite} onChange={setLite}
          help={L("只暂停菜单栏或托盘弹窗的动效，数据照常刷新，主窗口不受影响。想让弹窗也播放动画，请关闭此项。")} />
      </div>
      <Note size={10}>{reduced ? L("系统已开启减少动态效果，当前仅显示静态画面。") :
        level === "still" ? L("当前保留主题配色与静态画面。切换到轻柔或绚丽可恢复动画。") :
        lite ? L("菜单栏弹窗只显示静态画面。关闭弹窗轻量模式，即可跟随这里的动效设置。") :
        L("悬停预览，点击应用到三个窗口。经典脉刻不显示特效。")}</Note>
    </div>
  );
}
