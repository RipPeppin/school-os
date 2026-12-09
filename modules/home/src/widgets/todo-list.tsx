import type { TodoItem } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { WorkKindIcon } from "@school-os/ui/components/work-kind";
import { statusIcon } from "@school-os/ui/lib/icons";

import { relativeDay, shortDate } from "@school-os/ui/lib/format";

const tone = {
  overdue: "destructive",
  dueToday: "warning",
  upcoming: "outline",
  done: "success",
} as const;

/** Due and overdue work, overdue first. Each row says what, which class, and when. */
export function TodoList({
  items,
  today,
  limit,
}: {
  items: TodoItem[];
  today: string;
  limit?: number;
}) {
  const { t } = useTranslation();
  const open = items.filter((i) => i.state !== "done");
  const order = { overdue: 0, dueToday: 1, upcoming: 2, done: 3 };
  const sorted = [...open].sort(
    (a, b) => order[a.state] - order[b.state] || a.lineItem.dueAt.localeCompare(b.lineItem.dueAt),
  );
  const shown = limit ? sorted.slice(0, limit) : sorted;

  if (shown.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
        <statusIcon.success className="size-4 text-success" aria-hidden />
        {t("todo.allDone")}
      </p>
    );
  }

  return (
    <ul className="flex flex-col divide-y rounded-xl border bg-card">
      {shown.map((item) => (
        <li key={item.lineItem.id} className="flex items-center gap-3 p-3">
          <WorkKindIcon kind={item.lineItem.kind} />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{item.lineItem.title}</span>
            <span className="truncate text-sm text-muted-foreground">
              {t(`work.kind.${item.lineItem.kind}`)} · {item.section.courseName}
            </span>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <Badge variant={tone[item.state]}>{t(`todo.state.${item.state}`)}</Badge>
            <span className="text-xs text-muted-foreground" title={shortDate(item.lineItem.dueAt)}>
              {relativeDay(item.lineItem.dueAt, today)}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
