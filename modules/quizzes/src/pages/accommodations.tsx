import { type PersonId, QuizAccommodation, type SectionId } from "@school-os/contract";
import { useId } from "react";
import { XIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldError, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { personName, shortDate, time } from "@school-os/ui/lib/format";

import { useClassDeparted, useClassRoster } from "../hooks.ts";

/** One student's accommodations as typed in the form. */
export type AccommodationDraft = {
  studentId: PersonId;
  extraMinutes: string;
  extraAttempts: string;
  dueAt: string;
};

export const toDraft = (a: QuizAccommodation): AccommodationDraft => ({
  studentId: a.studentId,
  extraMinutes: String(a.extraMinutes),
  extraAttempts: String(a.extraAttempts),
  dueAt: a.dueAt ?? "",
});

/** An empty box means none. */
const extra = (typed: string) => (typed.trim() === "" ? 0 : Number(typed));

/** The accommodation the draft describes, or null while the contract refuses it. */
export function fromDraft(d: AccommodationDraft): QuizAccommodation | null {
  const parsed = QuizAccommodation.safeParse({
    studentId: d.studentId,
    extraMinutes: extra(d.extraMinutes),
    extraAttempts: extra(d.extraAttempts),
    dueAt: d.dueAt || null,
  });
  return parsed.success ? parsed.data : null;
}

/** The same list as text, for staff who may see it but not change it. */
export function ReadOnlyAccommodations({
  sectionId,
  accommodations,
}: {
  sectionId: SectionId;
  accommodations: readonly QuizAccommodation[];
}) {
  const { t } = useTranslation();
  const roster = useClassRoster(sectionId);
  const departed = useClassDeparted(sectionId);
  return (
    <div className="flex flex-col gap-1">
      <h3 className="font-medium">{t("quizzes.accommodations")}</h3>
      <ul className="flex flex-col gap-1">
        {accommodations.map((a) => {
          const has = (s: { id: string }) => s.id === a.studentId;
          const student = roster.data?.find(has) ?? departed.data?.find(has);
          return (
            <li key={a.studentId}>
              <bdi className="font-medium">{student ? personName(student) : a.studentId}</bdi> ·{" "}
              {t("quizzes.extraMinutes")}: {a.extraMinutes} · {t("quizzes.extraAttempts")}:{" "}
              {a.extraAttempts}
              {a.dueAt && ` · ${t("quizzes.ownDueAt")}: ${shortDate(a.dueAt)}, ${time(a.dueAt)}`}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Extra time, extra attempts and a later due date for single students, for example from a 504
 * plan or an IEP (issue 201). Only the class's staff see this list.
 */
export function Accommodations({
  sectionId,
  drafts,
  onChange,
  tried,
  unavailable,
}: {
  sectionId: SectionId;
  drafts: AccommodationDraft[];
  onChange: (drafts: AccommodationDraft[]) => void;
  tried: boolean;
  unavailable: readonly string[];
}) {
  const { t } = useTranslation();
  const roster = useClassRoster(sectionId);
  const departed = useClassDeparted(sectionId);
  const ids = useId();
  const students = roster.data ?? [];
  const nameOf = (id: string) => {
    const s = students.find((x) => x.id === id) ?? departed.data?.find((x) => x.id === id);
    return s ? personName(s) : id;
  };
  const unused = students.filter((s) => !drafts.some((d) => d.studentId === s.id));
  const update = (id: PersonId, change: Partial<AccommodationDraft>) =>
    onChange(drafts.map((d) => (d.studentId === id ? { ...d, ...change } : d)));

  return (
    <fieldset className="flex flex-col gap-3" aria-describedby={`${ids}-help`}>
      <legend className="font-medium">{t("quizzes.accommodations")}</legend>
      <p id={`${ids}-help`} className="text-sm text-muted-foreground">
        {t("quizzes.accommodationsHelp")}
      </p>
      {roster.isError && <ErrorText>{t("quizzes.rosterFailed")}</ErrorText>}
      {drafts.length > 0 && (
        <ul className="flex flex-col gap-3">
          {drafts.map((d) => {
            const name = nameOf(d.studentId);
            const bad = tried && fromDraft(d) === null;
            const refused = unavailable.includes(d.studentId);
            const id = `${ids}-${d.studentId}`;
            return (
              <li key={d.studentId} className="flex flex-col gap-2 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("quizzes.accommodationRemove", { name })}
                    aria-describedby={refused ? `${id}-unavailable` : undefined}
                    onClick={() => onChange(drafts.filter((x) => x.studentId !== d.studentId))}
                  >
                    <XIcon aria-hidden />
                  </Button>
                </div>
                {refused && (
                  <FieldError id={`${id}-unavailable`}>
                    {t("quizzes.accommodationUnavailable")}
                  </FieldError>
                )}
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field data-invalid={bad || undefined}>
                    <FieldLabel htmlFor={`${id}-minutes`}>{t("quizzes.extraMinutes")}</FieldLabel>
                    <Input
                      id={`${id}-minutes`}
                      type="number"
                      inputMode="numeric"
                      value={d.extraMinutes}
                      aria-invalid={bad || undefined}
                      aria-describedby={bad ? `${id}-error` : undefined}
                      onChange={(e) => update(d.studentId, { extraMinutes: e.target.value })}
                    />
                  </Field>
                  <Field data-invalid={bad || undefined}>
                    <FieldLabel htmlFor={`${id}-attempts`}>{t("quizzes.extraAttempts")}</FieldLabel>
                    <Input
                      id={`${id}-attempts`}
                      type="number"
                      inputMode="numeric"
                      value={d.extraAttempts}
                      aria-invalid={bad || undefined}
                      aria-describedby={bad ? `${id}-error` : undefined}
                      onChange={(e) => update(d.studentId, { extraAttempts: e.target.value })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${id}-due`}>{t("quizzes.ownDueAt")}</FieldLabel>
                    <Input
                      id={`${id}-due`}
                      type="datetime-local"
                      value={d.dueAt.slice(0, 16)}
                      onChange={(e) =>
                        update(d.studentId, { dueAt: e.target.value ? `${e.target.value}:00` : "" })
                      }
                    />
                  </Field>
                </div>
                {bad && (
                  <FieldError id={`${id}-error`}>
                    {t("quizzes.accommodationBad", {
                      minutes: QuizAccommodation.shape.extraMinutes.maxValue,
                      attempts: QuizAccommodation.shape.extraAttempts.maxValue,
                    })}
                  </FieldError>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {unused.length > 0 && (
        <Field className="max-w-72">
          <FieldLabel htmlFor={`${ids}-add`}>{t("quizzes.accommodationAdd")}</FieldLabel>
          <Select
            items={unused.map((s) => ({ value: s.id, label: personName(s) }))}
            value={null}
            onValueChange={(v) => {
              const student = unused.find((s) => s.id === v);
              if (student)
                onChange([
                  ...drafts,
                  { studentId: student.id, extraMinutes: "0", extraAttempts: "0", dueAt: "" },
                ]);
            }}
          >
            <SelectTrigger id={`${ids}-add`}>
              <SelectValue placeholder={t("quizzes.accommodationPick")} />
            </SelectTrigger>
            <SelectContent>
              {unused.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {personName(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
    </fieldset>
  );
}
