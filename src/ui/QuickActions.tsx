import { Picker } from "./Picker";
import { useEffect, useRef, useState } from "react";
import { call, inTauri } from "../lib/collector";
import { fetchHudState, setHudVisible } from "../lib/hudPrefs";
import { L } from "../lib/i18n";
import { getPref, setPref, usePrefsVersion } from "../lib/prefs";
import { privacyMaskEnabled, setPrivacyMask } from "../lib/privacyMask";
import { rangeLabel, useUsageStore } from "../lib/store";
import { DISPLAY_RANGES, type RangeKey } from "../lib/types";
import { LITE_EFFECTS_KEY } from "../themes/appearance";
import { Icon } from "./Icon";
import "./quickActions.css";

export function RangePicker({ range, onChange }: { range: RangeKey; onChange: (range: RangeKey) => void }) {
  return (
    <Picker<RangeKey> icon="calendar" className="range-picker" label={L("用量时间范围")} value={range} onChange={onChange}
      options={DISPLAY_RANGES.map((key) => ({ value: key, label: rangeLabel(key) }))} />
  );
}

function Action({ icon, label, hint, checked, onClick, disabled, danger }: {
  icon: string; label: string; hint?: string; checked?: boolean; onClick: () => void; disabled?: boolean; danger?: boolean;
}) {
  return (
    <button type="button" className="quick-row" data-danger={danger} onClick={onClick} disabled={disabled}
      role={checked === undefined ? undefined : "switch"} aria-checked={checked}>
      <Icon name={icon} size={17} />
      <span>{label}{hint && <small>{hint}</small>}</span>
      {checked != null ? <i aria-hidden="true" /> : <Icon name="chevron.right" size={13} />}
    </button>
  );
}

type Props = {
  range: RangeKey;
  onThemes: () => void;
  popover?: boolean;
};

function Actions({ range, onThemes, popover, close }: Props & { close: () => void }) {
  usePrefsVersion();
  const { usage, lastUpdated } = useUsageStore();
  const [hud, setHud] = useState<boolean>();
  const [awake, setAwake] = useState<boolean>();
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const lite = getPref(LITE_EFFECTS_KEY, false);
  const masked = privacyMaskEnabled();
  useEffect(() => {
    if (!inTauri) return;
    let disposed = false;
    let off: (() => void) | undefined;
    void fetchHudState().then((cfg) => { if (!disposed) setHud(cfg.visible); });
    void call<boolean>("keep_awake_active").then((value) => { if (!disposed) setAwake(value); });
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const stop = await listen<{ visible: boolean }>("tokpulse://hud-state", ({ payload }) => setHud(payload.visible));
      if (disposed) stop();
      else off = stop;
    });
    return () => { disposed = true; off?.(); };
  }, []);

  const share = async () => {
    if (!usage || busy) return;
    setBusy(true);
    try {
      const { copyUsageImage, currentShareVisibility } = await import("../lib/share");
      const done = await copyUsageImage(usage, range, currentShareVisibility(), lastUpdated);
      setFeedback(done ? L("已复制分享图到剪贴板") : L("复制失败，请检查剪贴板权限后重试。"));
    } catch {
      setFeedback(L("复制失败，请检查剪贴板权限后重试。"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <header><h2>{L("快捷操作")}</h2><button type="button" className="circle-button" aria-label={L("关闭")} onClick={close}><Icon name="xmark" /></button></header>
      {inTauri && <Action icon="panel.top" label={L("显示桌面悬浮胶囊")} hint={L("在其他应用上方查看用量和额度")}
        checked={hud ?? false} disabled={hud == null} onClick={() => void setHudVisible(!hud).then((state) => setHud(state.visible))} />}
      <Action icon="eye.off" label={L("隐藏账号和邮箱")} checked={masked} onClick={() => setPrivacyMask(!masked)} />
      {inTauri && <Action icon="cup.and.saucer" label={L("防止电脑自动休眠")} checked={awake ?? false} disabled={awake == null}
        onClick={() => void call<boolean>("set_keep_awake", { on: !awake }).then((next) => { if (next != null) setAwake(next); })} />}
      {popover && <Action icon="bolt.fill" label={L("轻量模式")} hint={L("仅暂停弹窗动效，主窗口不受影响")}
        checked={lite} onClick={() => setPref(LITE_EFFECTS_KEY, !lite)} />}
      <hr />
      <Action icon="palette" label={L("特效主题")} onClick={() => { close(); onThemes(); }} />
      <Action icon="photo.on.rectangle" label={L("复制%@用量图", rangeLabel(range))} disabled={!usage || busy} onClick={() => void share()} />
      {feedback && <p role="status">{feedback}</p>}
      {inTauri && <><hr /><Action icon="power" label={L("退出 TokPulse")} danger onClick={() => void call("quit_app")} /></>}
    </>
  );
}

export function QuickActions(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const dialog = ref.current!;
    dialog.showModal();
    const close = () => dialog.close();
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, [open]);
  return (
    <>
      <button type="button" className={props.popover ? "popover-btn" : "rail-nav-btn"} aria-haspopup="dialog"
        aria-label={L("快捷操作")} aria-expanded={open} onClick={() => setOpen(true)}>
        <Icon name="sliders" size={props.popover ? 14 : 16} />
        <span>{L("快捷操作")}</span>
      </button>
      <dialog ref={ref} className="quick-actions" aria-label={L("快捷操作")} onClose={() => setOpen(false)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            ref.current?.close();
          }
        }}
        onClick={(event) => { if (event.target === ref.current) ref.current?.close(); }}>
        {open && <div><Actions {...props} close={() => ref.current?.close()} /></div>}
      </dialog>
    </>
  );
}
