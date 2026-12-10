import {
  PersonId,
  pickedPoints,
  rubricPoints,
  type Rubric,
  type RubricPicks,
} from "@school-os/contract";
import { CheckIcon } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorText } from "@school-os/ui/components/error-text";
import { cn } from "@school-os/ui/lib/utils";

import { useAssess, useRubric } from "../hooks.ts";

/**
 * Level pickers in the grading view. A pick is saved at once and fills the score field through
 * `onScore`; the teacher still saves the score, and can change it, with the grading form.
 */
export function RubricGrading({
  assignmentId,
  studentId,
  onScore,
}: {
  assignmentId: string;
  studentId: string;
  onScore: (points: number) => void;
}) {
  const { t } = useTranslation();
  const rubric = useRubric(assignmentId, studentId);
  if (rubric.isError) return <ErrorText>{t("rubrics.loadFailed")}</ErrorText>;
  if (!rubric.data?.rubric) return null;
  return (
    <Pickers
      assignmentId={assignmentId}
      studentId={studentId}
      rubric={rubric.data.rubric}
      saved={rubric.data.picks}
      onScore={onScore}
    />
  );
}

function Pickers({
  assignmentId,
  studentId,
  rubric,
  saved,
  onScore,
}: {
  assignmentId: string;
  studentId: string;
  rubric: Rubric;
  saved: RubricPicks | null;
  onScore: (points: number) => void;
}) {
  const { t } = useTranslation();
  const assess = useAssess();
  const id = useId();
  const [picks, setPicks] = useState<RubricPicks>(() => saved ?? rubric.criteria.map(() => null));
  const pick = (criterion: number, level: number) => {
    const next = picks.map((p, i) => (i === criterion ? level : p));
    setPicks(next);
    onScore(pickedPoints(rubric.criteria, next));
    assess.mutate({ assignmentId, studentId: PersonId.parse(studentId), picks: next });
  };

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h4 id={`${id}-title`} className="text-sm font-semibold">
          {t("rubrics.title")}
        </h4>
        <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {t("rubrics.picked", {
            points: pickedPoints(rubric.criteria, picks),
            total: rubricPoints(rubric.criteria),
          })}
        </span>
      </div>
      {rubric.criteria.map((c, ci) => (
        <fieldset key={ci} className="flex flex-col gap-1.5">
          <legend className="mb-1 text-sm font-medium" dir="auto">
            {c.title}
          </legend>
          <div className="flex flex-wrap gap-2">
            {c.levels.map((l, li) => (
              <label
                key={li}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm",
                  "has-focus-visible:outline-2 has-focus-visible:outline-ring",
                  picks[ci] === li ? "border-primary bg-primary/10" : "hover:bg-muted",
                )}
              >
                <input
                  type="radio"
                  name={`${id}-${ci}`}
                  className="sr-only"
                  checked={picks[ci] === li}
                  onChange={() => pick(ci, li)}
                />
                <span dir="auto">{l.title}</span>
                <span className="text-muted-foreground tabular-nums">
                  {t("rubrics.points", { count: l.points })}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {assess.isError && <ErrorText>{t("rubrics.assessFailed")}</ErrorText>}
    </section>
  );
}

/** The rubric on a student's work page, with the picked levels once the work is posted. */
export function RubricView({
  assignmentId,
  studentId,
}: {
  assignmentId: string;
  studentId: string | undefined;
}) {
  const { t } = useTranslation();
  const rubric = useRubric(assignmentId, studentId);
  const id = useId();
  if (!rubric.data?.rubric) return null;
  const { criteria } = rubric.data.rubric;
  const picks = rubric.data.picks;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id={id} className="font-semibold">
          {t("rubrics.title")}
        </h3>
        <span className="text-sm text-muted-foreground tabular-nums">
          {picks
            ? t("rubrics.picked", {
                points: pickedPoints(criteria, picks),
                total: rubricPoints(criteria),
              })
            : t("rubrics.total", { count: rubricPoints(criteria) })}
        </span>
      </div>
      <ul className="flex flex-col gap-3">
        {criteria.map((c, ci) => (
          <li key={ci} className="flex flex-col gap-1.5">
            <p className="text-sm font-medium" dir="auto">
              {c.title}
            </p>
            <ul className="flex flex-wrap gap-2">
              {c.levels.map((l, li) => {
                const chosen = picks?.[ci] === li;
                return (
                  <li
                    key={li}
                    className={cn(
                      "flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm",
                      chosen && "border-primary bg-primary/10 font-medium",
                    )}
                  >
                    {chosen && <CheckIcon className="size-4" aria-hidden />}
                    <span dir="auto">{l.title}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {t("rubrics.points", { count: l.points })}
                    </span>
                    {chosen && <span className="sr-only">{t("rubrics.chosen")}</span>}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
