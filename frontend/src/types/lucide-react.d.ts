declare module "lucide-react" {
  import * as React from "react";
  export interface LucideProps extends React.SVGProps<SVGSVGElement> {
    size?: string | number;
    color?: string;
    strokeWidth?: string | number;
    className?: string;
  }
  export type Icon = React.ForwardRefExoticComponent<
    LucideProps & React.RefAttributes<SVGSVGElement>
  >;

  export const ArrowUp: Icon;
  export const ArrowRight: Icon;
  export const ArrowLeft: Icon;
  export const ArrowDown: Icon;
  export const LoaderCircle: Icon;
  export const MessageSquarePlus: Icon;
  export const MessageSquareCode: Icon;
  export const Sparkles: Icon;
  export const Trash2: Icon;
  export const Trash: Icon;
  export const LogOut: Icon;
  export const Calendar: Icon;
  export const CalendarDays: Icon;
  export const RefreshCcw: Icon;
  export const RefreshCw: Icon;
  export const Check: Icon;
  export const CheckCircle2: Icon;
  export const Video: Icon;
  export const Copy: Icon;
  export const AlertCircle: Icon;
  export const ExternalLink: Icon;
  export const X: Icon;
  export const ChevronDown: Icon;
  export const ChevronUp: Icon;
  export const ChevronRight: Icon;
  export const ChevronLeft: Icon;
  export const Send: Icon;
  export const Bot: Icon;
  export const User: Icon;
  export const Users: Icon;
  export const Clock: Icon;
  export const Shield: Icon;
  export const ShieldCheck: Icon;
  export const Cpu: Icon;
  export const Zap: Icon;
  export const Code2: Icon;
  export const Database: Icon;
  export const Layers: Icon;
  export const Terminal: Icon;
  export const Lock: Icon;
  export const Workflow: Icon;
  export const Activity: Icon;
  export const Award: Icon;
  export const FileCode: Icon;
  export const Compass: Icon;
  export const Play: Icon;
  export const RotateCcw: Icon;

  // added for the landing page
  export const ArrowUpRight: Icon;
  export const ArrowDownRight: Icon;
  export const Brain: Icon;
  export const Fingerprint: Icon;
  export const Globe: Icon;
  export const Globe2: Icon;
  export const KeyRound: Icon;
  export const Network: Icon;
  export const Plus: Icon;
  export const Radio: Icon;
  export const Route: Icon;
  export const ScanSearch: Icon;
  export const ShieldAlert: Icon;
  export const ShieldX: Icon;
  export const Timer: Icon;
  export const CircleCheck: Icon;
  export const CircleAlert: Icon;
  export const TriangleAlert: Icon;
  export const Gauge: Icon;
  export const Mail: Icon;
  export const Mic: Icon;
  export const Square: Icon;
  export const Menu: Icon;
  export const Inbox: Icon;
  export const MessagesSquare: Icon;
  export const AudioLines: Icon;
  export const CalendarPlus: Icon;
  export const CheckCheck: Icon;
  export const GitBranch: Icon;
  export const Minus: Icon;
  export const Github: Icon;
}
