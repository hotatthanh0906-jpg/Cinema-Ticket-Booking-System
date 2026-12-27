import {
  Ban,
  CheckCircle2,
  FilePenLine,
  PlayCircle,
  Subtitles,
  TicketCheck,
  Volume2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { SHOWTIME_STATUS_META } from './showtime-validation.js';

const STATUS_STYLE_MAP = Object.freeze({
  draft: {
    icon: FilePenLine,
    className:
      'border-amber-500/40 bg-amber-500/12 text-amber-800 dark:border-[#f5c518]/40 dark:bg-[#f5c518]/12 dark:text-[#f5c518]',
  },
  on_sale: {
    icon: TicketCheck,
    className:
      'border-emerald-600/35 bg-emerald-500/12 text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-400/12 dark:text-emerald-300',
  },
  started: {
    icon: PlayCircle,
    className:
      'border-sky-600/35 bg-sky-500/12 text-sky-800 dark:border-sky-400/35 dark:bg-sky-400/12 dark:text-sky-300',
  },
  completed: {
    icon: CheckCircle2,
    className: 'border-border bg-muted text-muted-foreground',
  },
  cancelled: {
    icon: Ban,
    className:
      'border-destructive/35 bg-destructive/10 text-destructive dark:border-red-400/35 dark:bg-red-500/12 dark:text-red-300',
  },
});

const FORMAT_STYLE_MAP = Object.freeze({
  IMAX: 'border-[#b8860b]/45 bg-[#f5c518]/18 text-[#7a5800] dark:border-[#f5c518]/45 dark:bg-[#f5c518]/15 dark:text-[#f5c518]',
  '3D': 'border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:border-indigo-400/35 dark:bg-indigo-400/12 dark:text-indigo-300',
  '2D': 'border-border bg-muted/70 text-foreground',
});

export function ShowtimeStatusBadge({ status, className }) {
  const meta = SHOWTIME_STATUS_META[status];
  const style = STATUS_STYLE_MAP[status] ?? STATUS_STYLE_MAP.completed;
  const Icon = style.icon;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        style.className,
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{meta?.label ?? status}</span>
    </span>
  );
}

export function ShowtimeFormatBadge({ format, className }) {
  const style = FORMAT_STYLE_MAP[format] ?? FORMAT_STYLE_MAP['2D'];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-bold tracking-wide uppercase',
        style,
        className,
      )}
    >
      {format}
    </span>
  );
}

export function ShowtimeLanguageBadge({ languageMode, className }) {
  const isDubbed = languageMode === 'dubbed';
  const Icon = isDubbed ? Volume2 : Subtitles;
  const label = isDubbed ? 'Lồng tiếng' : 'Phụ đề';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border border-border/80 bg-background px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground',
        className,
      )}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
