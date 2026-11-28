import type { CSSProperties } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowDownCircle,
  ArrowUp,
  ArrowUpCircle,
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
  Download,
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
  List,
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
  ShieldCheck,
  SlidersHorizontal,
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
  "arrow.up.circle": ArrowUpCircle,
  download: Download,
  list: List,
  "shield.check": ShieldCheck,
  sliders: SlidersHorizontal,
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
      <rect x="1.5" y="1.5" width="29" height="29" rx="8" fill="#13171E" stroke="rgba(45, 212, 191, 0.42)" strokeWidth="1.2" />
      <path d="M5 10.5H27" stroke="rgba(255, 255, 255, 0.08)" strokeWidth="0.75" />
      <path d="M5 21.5H27" stroke="rgba(255, 255, 255, 0.08)" strokeWidth="0.75" />
      <path
        d="M5.5 16.5H10.2L12.6 10.4L15.7 21.6L18.8 9.2L21.3 17.1H26.5"
        stroke="#2DD4BF"
        strokeWidth="2.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="26.5" cy="17.1" r="1.7" fill="#2DD4BF" />
    </svg>
  );
}
