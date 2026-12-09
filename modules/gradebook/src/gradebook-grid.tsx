import { useRef, useState } from "react";
import type { Category, LineItem, Person, Result } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { WorkKindIcon } from "@school-os/ui/components/work-kind";
import { toast } from "@school-os/ui/components/toast";
import { statusIcon } from "@school-os/ui/lib/icons";
import { percent, personName, shortDate } from "@school-os/ui/lib/format";

import { useSetResult } from "./hooks.ts";

type Book = {
  lineItems: LineItem[];
  students: Person[];
  results: Result[];
  averages: Record<string, number | null>;
  categories: Category[];
};

/**
 * Students down the side, newest work first across the top, like the
 * spreadsheet teachers already use. Type a score and press Enter: it saves and
 * moves down to the next student. Work waiting to be graded is marked.
 */
export function GradebookGrid({ book, today }: { book: Book; today: string }) {
  const { t } = useTranslation();
  // Work that is due, newest first. Work not yet due joins the grid on its due date.
  const items = book.lineItems.filter((li) => li.dueAt.slice(0, 10) <= today).reverse();
  const byKey = new Map(book.results.map((r) => [`${r.lineItemId}:${r.studentId}`, r]));
  const categoryName = new Map(book.categories.map((c) => [c.id, c.name]));
  const grid = useRef<HTMLTableElement>(null);

  /** Focus the cell input below (or above) this one. */
  function move(row: number, col: number, step: 1 | -1) {
    const next = grid.current?.querySelector<HTMLInputElement>(
      `[data-cell="${row + step}:${col}"]`,
    );
    next?.focus();
    next?.select();
  }

  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table ref={grid} className="w-full border-collapse text-sm">
        <caption className="sr-only">{t("classes.gradebook.caption")}</caption>
        <thead>
          <tr className="border-b">
            <th
              scope="col"
              className="sticky start-0 z-10 min-w-40 bg-card p-3 text-start font-medium"
            >
              {t("classes.gradebook.student")}
            </th>
            <th scope="col" className="min-w-20 p-3 text-end font-medium">
              {t("classes.gradebook.average")}
            </th>
            {items.map((item) => (
              <th
                key={item.id}
                scope="col"
                className="min-w-28 p-3 text-start align-bottom font-normal"
              >
                <WorkKindIcon kind={item.kind} size="sm" className="mb-1.5" />
                <span className="line-clamp-2 font-medium" dir="auto">
                  {item.title}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {shortDate(item.dueAt)} · {categoryName.get(item.categoryId)} ·{" "}
                  {t("classes.gradebook.outOf", { points: item.pointsPossible })}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {book.students.map((student, row) => {
            const average = book.averages[student.id] ?? null;
            return (
              <tr key={student.id} className="border-b last:border-0">
                <th scope="row" className="sticky start-0 z-10 bg-card p-3 text-start font-medium">
                  {personName(student)}
                </th>
                <td className="p-3 text-end tabular-nums">
                  {average === null ? (
                    <span className="text-muted-foreground">{t("classes.grades.noneYet")}</span>
                  ) : (
                    percent(average)
                  )}
                </td>
                {items.map((item, col) => (
                  <td key={item.id} className="p-1.5">
                    <GradeCell
                      item={item}
                      student={student}
                      result={byKey.get(`${item.id}:${student.id}`)}
                      cell={`${row}:${col}`}
                      onMove={(step) => move(row, col, step)}
                    />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function GradeCell({
  item,
  student,
  result,
  cell,
  onMove,
}: {
  item: LineItem;
  student: Person;
  result: Result | undefined;
  cell: string;
  onMove: (step: 1 | -1) => void;
}) {
  const { t } = useTranslation();
  const saved = result?.score === null || result?.score === undefined ? "" : String(result.score);
  const [value, setValue] = useState(saved);
  const save = useSetResult({
    onError: () => {
      setValue(saved);
      toast.add({ title: t("classes.gradebook.notSaved"), type: "error" });
    },
  });

  function commit() {
    if (value === saved) return;
    const score = value.trim() === "" ? null : Number(value);
    if (score !== null && (Number.isNaN(score) || score < 0)) {
      setValue(saved);
      return;
    }
    save.mutate({ lineItemId: item.id, studentId: student.id, score });
  }

  const status = result?.status;
  const waiting = status === "submitted" && value === "";
  const label = t("classes.gradebook.cellLabel", {
    student: personName(student),
    item: item.title,
  });
  return (
    <div className="relative">
      <input
        data-cell={cell}
        inputMode="decimal"
        aria-label={label}
        aria-describedby={status === "missing" || waiting ? `${cell}-status` : undefined}
        value={value}
        placeholder={
          status === "missing"
            ? t("classes.gradebook.missing")
            : status === "excused"
              ? t("classes.gradebook.excused")
              : ""
        }
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "ArrowDown") {
            e.preventDefault();
            commit();
            onMove(1);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            commit();
            onMove(-1);
          } else if (e.key === "Escape") {
            setValue(saved);
          }
        }}
        className="h-9 w-full rounded-md border border-transparent bg-transparent px-2 text-end tabular-nums outline-none placeholder:text-muted-foreground hover:border-input data-[missing=true]:placeholder:text-destructive focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 data-[saving=true]:opacity-60 data-[waiting=true]:bg-info/10"
        data-missing={status === "missing"}
        data-waiting={waiting}
        data-saving={save.isPending}
      />
      {(status === "missing" || waiting) && (
        <span id={`${cell}-status`} className="sr-only">
          {waiting ? t("classes.gradebook.waiting") : t("classes.gradebook.missing")}
        </span>
      )}
      {status === "missing" && !value && (
        <statusIcon.destructive
          aria-hidden
          className="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-destructive"
        />
      )}
      {(waiting || (status === "excused" && !value)) && (
        <statusIcon.info
          aria-hidden
          className="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-info"
        />
      )}
    </div>
  );
}
