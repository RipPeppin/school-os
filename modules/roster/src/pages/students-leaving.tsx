// One last day for a class that graduates, or several students at once (issue 949). The office's
// only; the server refuses everyone else, and applies the same rules as for one student.
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { errorKind, type LeavingReason, type StudentRow } from "@school-os/contract";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@school-os/ui/components/breadcrumb";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { ErrorText } from "@school-os/ui/components/error-text";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { firstName, gradeName, mediumDate, personName } from "@school-os/ui/lib/format";

import { useGroupLeavingPreview, useGroupLeavingSave, useMe, useStudents } from "../hooks.ts";
import { GroupLeavingHappens, GroupLeavingSaved, GroupLeavingStay } from "./group-leaving.tsx";
import { LeavingFields, validLastDay } from "./student-leaving.tsx";
import { listMemory } from "./student-parts.tsx";

/** Students whose grade isn't recorded, after every grade. */
const NO_GRADE = -1;
const gradeOf = (s: StudentRow) => s.gradeLevel ?? NO_GRADE;
const atSchool = (students: StudentRow[]) => students.filter((s) => !s.left);
function useList() {
  const { i18n } = useTranslation();
  return (items: string[]) => new Intl.ListFormat(i18n.language).format(items);
}

/** What the last save for several did, with its Undo, above the Students lists. */
export function GroupResult() {
  const [opened] = useState(listMemory.group);
  const [done, setDone] = useState(opened?.done);
  useEffect(() => {
    if (listMemory.group) listMemory.group = { ...listMemory.group, seen: true };
  }, []);
  if (!done) return null;
  return (
    <GroupLeavingSaved
      done={done}
      seen={done === opened?.done && opened.seen}
      onUndone={(result) => {
        const undone = { kind: "undone", result } as const;
        listMemory.group = { done: undone, seen: true };
        setDone(undone);
      }}
    />
  );
}

export function SeveralLeaving() {
  const { t } = useTranslation();
  const students = useStudents("");
  return (
    <Page width="narrow">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link to="/students" />}>{t("students.title")}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="rtl:[&>svg]:rotate-180" />
          <BreadcrumbItem>
            <BreadcrumbPage>{t("students.group.open")}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <PageHeader title={t("students.group.open")} description={t("students.group.intro")} />
      {students.data ? (
        <SeveralForm students={atSchool(students.data)} />
      ) : students.isError ? (
        <QueryError kind={errorKind(students.error)} onRetry={students.refetch} />
      ) : (
        <ListSkeleton rows={8} />
      )}
    </Page>
  );
}

function SeveralForm({ students: current }: { students: StudentRow[] }) {
  const { t } = useTranslation();
  const list = useList();
  const me = useMe();
  const today = me.today;
  const navigate = useNavigate();
  const hintId = useId();
  // Saved, and on the way to Students: the form stays as it was sent.
  const [leaving, setLeaving] = useState<StudentRow[]>();
  const save = useGroupLeavingSave<StudentRow>((result, sent) => {
    setLeaving(sent);
    listMemory.group = { done: { kind: "saved", result }, seen: false };
    void navigate({ to: "/students", ignoreBlocker: true });
  });
  const held = save.sent?.students ?? leaving;
  const students = held ?? current;
  // What the page opened with: who was in each grade then, and what each had.
  const [opened] = useState(() => current);
  const gradesNow = [...new Set(students.map(gradeOf))].toSorted((a, b) => b - a);
  // Only a press changes the grade, even when nobody is left in the one shown.
  const [grade, setGrade] = useState(gradesNow[0]);
  const grades =
    grade === undefined || gradesNow.includes(grade)
      ? gradesNow
      : [...gradesNow, grade].toSorted((a, b) => b - a);
  // Ticks and "new" are per grade and student: whoever arrives in a grade later, by any route, is
  // new and not ticked, so nobody the person hasn't seen there is saved.
  const inIts = (s: StudentRow) => `${gradeOf(s)} ${s.id}`;
  const [seen] = useState(() => new Set(opened.map(inIts)));
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(seen));
  const [away, setAway] = useState<ReadonlySet<string>>(new Set());
  const present = new Set(students.map(inIts));
  const justLeft = [...new Set([...seen, ...ticked])].filter(
    (k) => !present.has(k) && (!away.has(k) || ticked.has(k)),
  );
  if (justLeft.length) {
    setAway(new Set([...away, ...justLeft]));
    setTicked(new Set([...ticked].filter((k) => present.has(k))));
  }
  const isNew = (s: StudentRow) => away.has(inIts(s)) || !seen.has(inIts(s));
  // The end of the school year, as the school's own grading periods have it.
  const [lastDay, setLastDay] = useState(() => {
    const end = me.school.gradingPeriods
      .map((p) => p.endsOn)
      .toSorted()
      .at(-1);
    return end && end > today ? end : today;
  });
  const [reason, setReason] = useState<LeavingReason | null>("graduated");

  const inGrade = students.filter((s) => gradeOf(s) === grade);
  const chosen = inGrade.filter((s) => ticked.has(inIts(s)));
  const valid = validLastDay(lastDay);
  const preview = useGroupLeavingPreview(
    chosen.map((s) => s.id),
    valid && !held ? lastDay : undefined,
  );
  const ready = valid && chosen.length > 0 && !held && preview.data !== undefined;

  const replaced = chosen.filter((s) => s.lastDay && s.lastDay !== lastDay).length;
  const reasons = chosen.filter((s) => reason && s.reason && s.reason !== reason).length;
  const changed = chosen.filter((s) => {
    const was = opened.find((o) => o.id === s.id);
    if (!was || (was.lastDay === s.lastDay && was.reason === s.reason)) return false;
    // Has what Save writes, so there is nothing of theirs to overwrite.
    return !(s.lastDay === lastDay && (!reason || s.reason === reason));
  });
  const gone = opened.filter((o) => gradeOf(o) === grade && !present.has(inIts(o)));
  const refused = !held && save.error ? errorKind(save.error) : undefined;

  // Focus follows what happened: to the message, not to a button that was turned off.
  const problem = useRef<HTMLDivElement>(null);
  const nobody = useRef<HTMLOutputElement>(null);
  const emptied = grade !== undefined && inGrade.length === 0;
  const { error } = save;
  useEffect(() => {
    if (emptied) nobody.current?.focus();
    else if (error) problem.current?.focus();
  }, [emptied, error]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (save.unconfirmed) {
      save.again();
      return;
    }
    if (!ready) return;
    // An older save's result and Undo must not stand for this one.
    listMemory.group = undefined;
    save.send(
      {
        students: chosen.map((s) => ({
          studentId: s.id,
          seen: { lastDay: s.lastDay ?? null, reason: s.reason ?? null },
        })),
        lastDay,
        ...(reason && { reason }),
      },
      students,
    );
  };

  if (grade === undefined && !students.length)
    return <p className="text-muted-foreground">{t("students.none")}</p>;
  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <fieldset
        disabled={held !== undefined}
        className="flex min-w-0 flex-col gap-4 disabled:opacity-64"
      >
        <ToggleGroup
          aria-label={t("students.grade")}
          value={[String(grade)]}
          onValueChange={(v: string[]) => {
            if (!v[0]) return;
            setGrade(Number(v[0]));
            // A refusal for another grade is not this one's.
            save.clearError();
          }}
          variant="outline"
          className="flex-wrap"
        >
          {grades.map((g) => (
            <ToggleGroupItem key={g} value={String(g)}>
              {g === NO_GRADE ? t("students.noGrade") : gradeName(g)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {inGrade.length === 0 ? (
          <output ref={nobody} tabIndex={-1}>
            {grade === undefined || grade === NO_GRADE
              ? t("students.group.nobodyLeftNoGrade")
              : t("students.group.nobodyLeft", { grade: gradeName(grade) })}
          </output>
        ) : (
          <>
            <p id={hintId} className="text-sm text-muted-foreground">
              {t("students.group.pick")}
            </p>
            <ul
              aria-label={t("students.group.students")}
              aria-describedby={hintId}
              className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card"
            >
              {inGrade.map((s) => (
                <li key={s.id}>
                  <label
                    htmlFor={`${hintId}-${s.id}`}
                    className="flex min-h-14 cursor-pointer items-center gap-3 p-3 hover:bg-muted/50 sm:px-4"
                  >
                    <Checkbox
                      id={`${hintId}-${s.id}`}
                      checked={ticked.has(inIts(s))}
                      onCheckedChange={(on) => {
                        const next = new Set(ticked);
                        if (on) next.add(inIts(s));
                        else next.delete(inIts(s));
                        setTicked(next);
                      }}
                    />
                    <span className="flex min-w-0 flex-col wrap-anywhere">
                      <span className="font-medium">
                        <bdi>{personName(s)}</bdi>
                      </span>
                      {isNew(s) && (
                        <span className="text-sm font-medium">
                          {t(
                            ticked.has(inIts(s))
                              ? "students.group.newChosen"
                              : "students.group.new",
                          )}
                        </span>
                      )}
                      <span className="text-sm text-muted-foreground">
                        {s.lastDay
                          ? [
                              t("students.group.already", { date: mediumDate(s.lastDay) }),
                              s.reason && t(`students.leaving.reasons.${s.reason}`),
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          : list(s.parents.map(firstName))}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
        <LeavingFields
          lastDay={lastDay}
          onLastDay={setLastDay}
          reason={reason}
          onReason={setReason}
        />
      </fieldset>
      <GroupLeavingStay leaving={save.leaving} />
      {!held && valid && chosen.length > 0 && (
        <GroupLeavingHappens heading="h2" preview={preview} count={chosen.length} lastDay={lastDay}>
          {replaced > 0 && <li>{t("students.group.replaces", { count: replaced })}</li>}
          {reasons > 0 && <li>{t("students.group.replacesReason", { count: reasons })}</li>}
          {!reason && chosen.some((s) => s.reason) && <li>{t("students.group.reasonsStay")}</li>}
        </GroupLeavingHappens>
      )}
      <div ref={problem} tabIndex={-1} className="flex flex-col gap-2 outline-none empty:hidden">
        {!held && changed.length > 0 && (
          <ErrorText>
            {t("students.group.changed", { names: list(changed.map(personName)) })}
          </ErrorText>
        )}
        {!held && gone.length > 0 && (
          <ErrorText>{t("students.group.gone", { names: list(gone.map(personName)) })}</ErrorText>
        )}
        {refused && !(refused === "conflict" && changed.length > 0) && (
          <ErrorText>
            {t(refused === "conflict" ? "students.leaving.changed" : "students.leaving.failed")}
          </ErrorText>
        )}
        {save.unconfirmed && <ErrorText>{t("students.group.unconfirmed")}</ErrorText>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!save.unconfirmed && (
          <span className="text-muted-foreground">{t("students.group.later")}</span>
        )}
        <Button type="submit" disabled={save.saving || !(save.unconfirmed || ready)}>
          {held && !save.unconfirmed
            ? t("students.group.saving")
            : save.unconfirmed
              ? t("students.group.checkAgain")
              : !chosen.length || grade === undefined
                ? t("students.group.none")
                : grade === NO_GRADE
                  ? t("students.group.saveNoGrade", { count: chosen.length })
                  : t("students.group.save", { count: chosen.length, grade: gradeName(grade) })}
        </Button>
      </div>
    </form>
  );
}
