import { NewspaperIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { longDate } from "@school-os/ui/lib/format";

import { useMemoNeeds } from "../hooks.ts";
import { NeedsYou, type NeedRow } from "./needs-you.tsx";

/** The memo's rows for "Needs you": parts to check, and your own that were sent back (issue 857). */
export function useMemoNeedRows() {
  const { t } = useTranslation();
  const needs = useMemoNeeds();
  if (!needs.data) return { rows: [], isPending: needs.isPending };
  const { toCheck, checkWeekOf, sentBack } = needs.data;
  const rows: NeedRow[] = sentBack.map((item) => ({
    id: item.id,
    kind: "memo",
    icon: NewspaperIcon,
    tone: "warning",
    title: (
      <>
        {t("memo.needs.sentBack")} <bdi>{item.heading}</bdi>
      </>
    ),
    detail: <bdi>{item.note}</bdi>,
    link: { to: "/memo" },
  }));
  if (checkWeekOf)
    rows.push({
      id: "memo-check",
      kind: "memo",
      icon: NewspaperIcon,
      title: t("memo.needs.toCheck", { count: toCheck }),
      detail: t("memo.needs.week", { date: longDate(checkWeekOf) }),
      link: { to: "/memo", search: { week: checkWeekOf } },
    });
  return { rows, isPending: false };
}

/** For a Home with no other list: shown only when something in the memo waits. */
export function MemoNeeds() {
  const { rows } = useMemoNeedRows();
  return rows.length > 0 && <NeedsYou rows={rows} error={null} />;
}
