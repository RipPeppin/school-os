import { errorKind, groupOfEvent } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { QueryError } from "@school-os/ui/components/query-error";
import { shortDate } from "@school-os/ui/lib/format";
import { statusIcon, workKindIcon } from "@school-os/ui/lib/icons";

import { useMe, useStudentHome } from "../hooks.ts";
import { NeedsYou, type NeedRow } from "./needs-you.tsx";

/** A student's "Needs you": meetings off today, work due today, then missing work, newest first. */
export default function StudentNeeds() {
  const { t } = useTranslation();
  const me = useMe();
  const { data, isError, error, refetch } = useStudentHome();
  // Nothing is asked of a student who left (issue 925).
  const left = me.students[0]?.left;

  if (!data)
    return (
      <NeedsYou
        rows={undefined}
        error={isError && <QueryError kind={errorKind(error)} onRetry={refetch} />}
      />
    );

  const rows = data.events.flatMap((e): NeedRow[] =>
    e.calledOff && e.startsAt.startsWith(me.today)
      ? [
          {
            id: e.id,
            kind: "calledOff",
            icon: statusIcon.warning,
            tone: "warning",
            title: t("home.offToday", { group: e.calledOff.group }),
            detail: <bdi>{e.calledOff.reason}</bdi>,
            link: { to: "/groups/$groupId", params: { groupId: groupOfEvent(e.id) ?? "" } },
          },
        ]
      : [],
  );
  if (left && rows.length === 0) return null;
  // Work due today is the newest, so a long list of missing work never hides it behind "Show all".
  const work = left ? [] : data.todo.filter((x) => x.state !== "upcoming");
  for (const { lineItem, section, state, canTurnIn } of work.toSorted((a, b) =>
    b.lineItem.dueAt.localeCompare(a.lineItem.dueAt),
  )) {
    const missing = state === "overdue";
    rows.push({
      id: lineItem.id,
      kind: missing ? "missing" : "dueToday",
      icon: workKindIcon[lineItem.kind],
      tone: missing ? "destructive" : "warning",
      title: <bdi>{lineItem.title}</bdi>,
      detail: (
        <>
          {t(`todo.state.${state}`)}
          {missing &&
            ` · ${t("classes.family.wasDue", { date: shortDate(lineItem.dueAt) })}`} ·{" "}
          {t(`work.kind.${lineItem.kind}`)} · <bdi>{section.courseName}</bdi>
        </>
      ),
      note: missing
        ? t(canTurnIn ? "classes.family.canTurnInSelf" : "classes.family.askSelf")
        : undefined,
      link: { to: "/work/$assignmentId", params: { assignmentId: lineItem.id } },
    });
  }
  return <NeedsYou rows={rows} error={null} />;
}
