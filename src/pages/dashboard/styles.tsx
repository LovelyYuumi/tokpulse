// 数据面板专用的动画与滚动条样式（不改全局 styles.css），由 DashboardPage 挂一次。
// dash-badge-*：新解锁的成就徽章轻弹入（spring response 0.45 / damping 0.5）+ 金光扫过（BadgeView）；
// dash-confetti-fall：跨 token 里程碑时彩屑从顶部落下并淡出（ConfettiView）。
const CSS = `
.dash-hscroll {
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
  scrollbar-color: rgb(var(--fg-rgb) / 0.18) transparent;
}
.dash-hscroll::-webkit-scrollbar { height: 6px; }
.dash-hscroll::-webkit-scrollbar-thumb { background: rgb(var(--fg-rgb) / 0.18); border-radius: 3px; }
.dash-hscroll::-webkit-scrollbar-track { background: transparent; }

.dash-week {
  display: grid;
  gap: 2px;
}
.dash-day {
  display: grid;
  grid-template-columns: 3em 4em 1fr 6em minmax(7em, auto);
  gap: 8px;
  align-items: center;
  padding: 7px 8px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  text-align: left;
  cursor: pointer;
}
.dash-day > :is(b, span:last-child) { text-align: right; }
.dash-day b { color: var(--text-primary); }
.dash-day:disabled { color: var(--text-tertiary); cursor: default; }
.dash-day:enabled:hover { background: var(--bg-panel); }
.dash-day[aria-pressed="true"] { background: var(--accent-soft); }
.dash-track {
  height: 6px;
  border-radius: 3px;
  background: var(--border-subtle);
}
.dash-track span { display: block; border-radius: inherit; height: 100%; }

.dash-cell { transition: box-shadow 0.2s ease-out; }

.dash-bar { transition: width 0.22s ease-in-out, height 0.22s ease-in-out; }

@keyframes dash-badge-pop {
  0% { transform: scale(0.7); }
  45% { transform: scale(1.08); }
  70% { transform: scale(0.97); }
  85% { transform: scale(1.015); }
  100% { transform: scale(1); }
}
@keyframes dash-badge-shimmer {
  from { left: -130%; }
  to { left: 130%; }
}

@keyframes dash-confetti-fall {
  from { transform: translateY(-40px) rotate(var(--dash-rot)); opacity: 1; }
  to { transform: translateY(260px) rotate(var(--dash-rot)); opacity: 0; }
}

@keyframes dash-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
`;

export function DashboardStyles() {
  return <style>{CSS}</style>;
}
