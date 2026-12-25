import type { AttendanceStatus } from "@school-os/contract";
import { useTranslation } from "react-i18next";

/** Days this quarter by status, as plain numbers. */
export function AttendanceSummary({ summary }: { summary: Record<AttendanceStatus, number> }) {
  const { t } = useTranslation();
  const items: AttendanceStatus[] = ["present", "absent", "tardy", "excused"];
  return (
    <div className="@container">
      <dl className="grid grid-cols-4 divide-x rounded-xl border bg-card large-text:@max-[12em]:grid-cols-2 rtl:divide-x-reverse">
        {items.map((status) => (
          <div key={status} className="flex flex-col items-center gap-0.5 p-3">
            <dt className="text-xs text-muted-foreground">{t(`attendance.status.${status}`)}</dt>
            <dd className="text-xl font-semibold tabular-nums">{summary[status]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
