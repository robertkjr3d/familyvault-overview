import {
  Bell,
  ChartColumn,
  FilePen,
  FileText,
  MessageSquare,
  RefreshCw,
  ScrollText,
} from "lucide-react";

// One place for the icons on the expanded-card sections.
const ICONS = {
  notes: [FilePen, "bg-sky-100 dark:bg-sky-950"],
  reminders: [Bell, "bg-amber-100 dark:bg-amber-950"],
  updates: [RefreshCw, "bg-green-100 dark:bg-green-950"],
  audit: [ScrollText, "bg-stone-200 dark:bg-stone-800"],
  documents: [FileText, "bg-orange-100 dark:bg-orange-950"],
  adviser: [MessageSquare, "bg-violet-100 dark:bg-violet-950"],
  chart: [ChartColumn, "bg-teal-100 dark:bg-teal-950"],
} as const;

export function SectionIcon({ name }: { name: keyof typeof ICONS }) {
  const [Icon, tint] = ICONS[name];
  return (
    <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${tint}`}>
      <Icon className="h-4 w-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
    </span>
  );
}
