import type { CSSProperties } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowDownCircle,
  ArrowUp,
  ArrowUpRight,
  AudioWaveform,
  BarChart3,
  Bell,
  Brain,
  Bug,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDollarSign,
  CircleX,
  Clock,
  Coffee,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  FileText,
  Flame,
  Folder,
  FolderOpen,
  Gauge,
  Globe,
  Hexagon,
  History,
  Images,
  Info,
  Key,
  Keyboard,
  Layers,
  LayoutGrid,
  LineChart,
  Link,
  ListChecks,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Network,
  PanelTop,
  PieChart,
  Pin,
  PinOff,
  Power,
  Radio,
  RefreshCw,
  RotateCw,
  Search,
  Server,
  Settings,
  Shield,
  Sparkles,
  Star,
  Stethoscope,
  Sun,
  Terminal,
  Timer,
  Trash2,
  TrendingUp,
  Type,
  User,
  Users,
  Wrench,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";

const MAP: Record<string, LucideIcon> = {
  "dollarsign.circle": CircleDollarSign,
  "arrow.down": ArrowDown,
  "arrow.up": ArrowUp,
  "arrow.up.right": ArrowUpRight,
  "bolt.fill": Zap,
  "square.stack.3d.up.fill": Layers,
  brain: Brain,
  "gauge.medium": Gauge,
  speedometer: Gauge,
  waveform: AudioWaveform,
  "chart.bar.fill": BarChart3,
  "xmark.circle": CircleX,
  "bubble.left": Users,
  "bubble.left.and.bubble.right": Users,
  "person.2": Users,
  "point.3.connected.trianglepath.dotted": Network,
  checklist: ListChecks,
  timer: Timer,
  "circle.hexagongrid.fill": Hexagon,
  "chart.pie.fill": PieChart,
  "chevron.down": ChevronDown,
  "chevron.left": ChevronLeft,
  "chevron.right": ChevronRight,
  "chevron.up.circle": ChevronUp,
  "info.circle": Info,
  "info.circle.fill": Info,
  clock: Clock,
  "clock.arrow.circlepath": History,
  "exclamationmark.triangle.fill": AlertTriangle,
  "exclamationmark.triangle": AlertTriangle,
  "arrow.clockwise.circle.fill": RefreshCw,
  "arrow.clockwise": RotateCw,
  "arrow.triangle.2.circlepath": RefreshCw,
  "arrow.down.circle": ArrowDownCircle,
  "arrow.down.circle.fill": ArrowDownCircle,
  folder: Folder,
  "folder.fill": FolderOpen,
  "chart.xyaxis.line": LineChart,
  "chart.bar": BarChart3,
  "chart.line.uptrend.xyaxis": TrendingUp,
  gearshape: Settings,
  "gearshape.fill": Settings,
  "gearshape.2": Settings,
  "photo.on.rectangle": Images,
  checkmark: Check,
  "checkmark.circle": CheckCircle2,
  "checkmark.circle.fill": CheckCircle2,
  power: Power,
  "dot.radiowaves.left.and.right": Radio,
  "cup.and.saucer": Coffee,
  "cup.and.saucer.fill": Coffee,
  "moon.zzz": Moon,
  moon: Moon,
  sun: Sun,
  monitor: Monitor,
  "doc.on.doc": Copy,
  "doc.text": FileText,
  magnifyingglass: Search,
  "magnifyingglass.circle": Search,
  key: Key,
  "key.fill": Key,
  "key.horizontal.fill": Key,
  lock: Lock,
  "lock.shield": Shield,
  globe: Globe,
  link: Link,
  terminal: Terminal,
  server: Server,
  "server.rack": Server,
  cpu: Cpu,
  "person.fill": User,
  "person.2.fill": Users,
  "bubble.left.fill": Users,
  "flame.fill": Flame,
  "star.fill": Star,
  sparkles: Sparkles,
  "wrench.and.screwdriver": Wrench,
  calendar: Calendar,
  trash: Trash2,
  xmark: X,
  "waveform.path.ecg": Activity,
  activity: Activity,
  keyboard: Keyboard,
  pin: Pin,
  "pin.slash": PinOff,
  maximize: Maximize2,
  minimize: Minimize2,
  eye: Eye,
  "eye.off": EyeOff,
  stethoscope: Stethoscope,
  ladybug: Bug,
  "square.grid.2x2": LayoutGrid,
  "textformat.size": Type,
  "menubar.rectangle": PanelTop,
  "panel.top": PanelTop,
  bell: Bell,
};

export function Icon({
  name,
  size = 12,
  color,
  strokeWidth = 2.2,
  style,
}: {
  name: string;
  size?: number;
  color?: string;
  strokeWidth?: number;
  style?: CSSProperties;
}) {
  const Component = MAP[name] ?? Info;
  return (
    <Component
      className="icon"
      size={size}
      color={color ?? "currentColor"}
      strokeWidth={strokeWidth}
      aria-hidden="true"
      focusable="false"
      style={{ flexShrink: 0, ...style }}
    />
  );
}

export function TokPulseLogo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id="tp-ring" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="55%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#f472b6" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="29" height="29" rx="9" fill="url(#tp-ring)" fillOpacity="0.14" stroke="url(#tp-ring)" strokeOpacity="0.48" strokeWidth="1.3" />
      <circle cx="16" cy="16" r="10.2" stroke="url(#tp-ring)" strokeWidth="2.1" strokeOpacity="0.85" />
      <path
        d="M7.5 16.5H11.5L13.6 11.8L16.1 20.5L18.7 10.6L20.7 16.9H24.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
