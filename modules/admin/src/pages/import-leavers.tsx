import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorKind, LastDay, type ImportPreview, type PersonId } from "@school-os/contract";
import {
  GroupLeavingHappens,
  GroupLeavingSaved,
  GroupLeavingStay,
  useGroupLeavingPreview,
  useGroupLeavingSave,
  type GroupLeavingDone,
} from "@school-os/module-roster";
import { Alert, AlertDescription, AlertTitle } from "@school-os/ui/components/alert";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Input } from "@school-os/ui/components/input";
import { PageSection } from "@school-os/ui/components/page";
import { useFormat } from "../format.ts";

type Review = ImportPreview["rosterReview"];
type Student = Extract<Review, { kind: "missing" }>["students"][number];

export function MissingStudents({
  review,
  disabled,
}: {
  /** Absent: nobody is missing, or it is unknown until the next check. */
  review: Review;
  disabled: boolean;
}) {
  const id = useId();
  const { t } = useTranslation();
  const { gradeName, personName } = useFormat();
  const [selected, setSelected] = useState<PersonId[]>([]);
  // The next check leaves out whoever has a last day by then, so their names and Undo stay here.
  const [saved, setSaved] = useState<Student[]>([]);
  // Undone since this review was made, so it may not name them. The next one does.
  const [back, setBack] = useState<{ review: Review; students: Student[] }>();
  const [done, setDone] = useState<GroupLeavingDone>();
  const [lastDay, setLastDay] = useState("");
  const save = useGroupLeavingSave<Student>((result, sent) => {
    setSaved((old) => [...old, ...sent]);
    setSelected([]);
    setDone({ kind: "saved", result });
  });
  const { unconfirmed } = save;

  const missing = [
    ...new Map(
      [
        ...(review?.kind === "missing" ? review.students : []),
        ...(back && (!review || back.review === review) ? back.students : []),
        ...saved,
        ...(save.sent?.students ?? []),
      ].map((s) => [s.id, s]),
    ).values(),
  ];
  const students = missing.filter((s) => !saved.some((x) => x.id === s.id));
  const choices = students.filter((s) => selected.includes(s.id)).map((s) => s.id);
  const valid = LastDay.safeParse(lastDay).success;
  const preview = useGroupLeavingPreview(choices, valid && !unconfirmed ? lastDay : undefined);

  const warning = review && review.kind !== "missing" && (
    <Alert>
      <AlertTitle>{t(`import.roster.${review.kind}`)}</AlertTitle>
      <AlertDescription>{t(`import.roster.${review.kind}Help`)}</AlertDescription>
    </Alert>
  );
  if (!missing.length && !done) return warning || null;

  const busy = disabled || save.saving;
  // Until an unconfirmed save is settled, everything stays as it was sent.
  const locked = busy || unconfirmed;
  const shown = valid && choices.length > 0 && preview.data !== undefined;
  const ready = !busy && (unconfirmed || shown);
  const submit = () => {
    if (!ready) return;
    if (unconfirmed) {
      save.again();
      return;
    }
    save.send(
      {
        students: choices.map((studentId) => ({
          studentId,
          seen: { lastDay: null, reason: null },
        })),
        lastDay,
      },
      students.filter((s) => choices.includes(s.id)),
    );
  };
  return (
    <PageSection
      title={t("import.rosterHeading", { count: missing.length })}
      description={t("import.rosterHelp")}
    >
      {warning}
      <GroupLeavingStay leaving={save.leaving} />
      {done && (
        <GroupLeavingSaved
          done={done}
          disabled={locked}
          onUndone={(result) => {
            const ids = done.kind === "saved" ? done.result.saved.map((s) => s.studentId) : [];
            const undone = saved.filter(
              (s) => ids.includes(s.id) && !result.skipped.some((k) => k.id === s.id),
            );
            setSaved(saved.filter((s) => !undone.includes(s)));
            setBack({
              review,
              students: [...(back && back.review === review ? back.students : []), ...undone],
            });
            setDone({ kind: "undone", result });
          }}
        />
      )}
      {students.length > 0 && (
        <form
          className="flex flex-col items-start gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <ul className="flex flex-col gap-2">
            {students.map((student) => {
              const checkboxId = `${id}-${student.id}`;
              return (
                <li key={student.id} className="flex items-center gap-2">
                  <Checkbox
                    id={checkboxId}
                    checked={selected.includes(student.id)}
                    disabled={locked}
                    onCheckedChange={(on) => {
                      save.clearError();
                      setSelected((old) =>
                        on ? [...old, student.id] : old.filter((value) => value !== student.id),
                      );
                    }}
                  />
                  <label htmlFor={checkboxId}>
                    <bdi>{personName(student)}</bdi> ({gradeName(student.gradeLevel)})
                  </label>
                </li>
              );
            })}
          </ul>
          {choices.length > 0 && (
            <>
              <label htmlFor={`${id}-day`}>{t("import.rosterLastDay")}</label>
              <Input
                id={`${id}-day`}
                type="date"
                min="2000-01-01"
                max="2100-12-31"
                value={lastDay}
                onChange={(event) => {
                  save.clearError();
                  setLastDay(event.target.value);
                }}
                disabled={locked}
                required
              />
              {valid && !unconfirmed && (
                <GroupLeavingHappens
                  heading="h3"
                  preview={preview}
                  count={choices.length}
                  lastDay={lastDay}
                />
              )}
              {save.error && (
                <ErrorText>
                  {t(
                    unconfirmed
                      ? "students.group.unconfirmed"
                      : errorKind(save.error) === "conflict"
                        ? "import.rosterChanged"
                        : "students.leaving.failed",
                  )}
                </ErrorText>
              )}
              <Button type="submit" variant="outline" disabled={!ready}>
                {t(
                  save.saving
                    ? "students.group.saving"
                    : unconfirmed
                      ? "students.group.checkAgain"
                      : "import.rosterSave",
                )}
              </Button>
            </>
          )}
        </form>
      )}
    </PageSection>
  );
}
