import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import {
  AGREE_POINTS,
  type QuestionResult,
  type RunSurvey,
  type School,
  type SurveyQuestion,
} from "@school-os/contract";
import { PrintDocument } from "@school-os/ui/components/print";

import { useSurveyText } from "../text.ts";

export const agreeKeys = [
  "stronglyDisagree",
  "disagree",
  "neutral",
  "agree",
  "stronglyAgree",
] as const;

/**
 * A closed survey's results laid out for paper (PrintDocument): group totals only, so not personal
 * data. Counts and percentages only, as the CSV: written answers are one person's words, so they are
 * never printed, and hidden questions stay hidden (docs/privacy.md, Surveys).
 */
export function ResultsReport({
  school,
  survey: s,
  answered,
  results,
}: {
  school: Pick<School, "name" | "print">;
  survey: RunSurvey;
  answered: number;
  results: QuestionResult[];
}) {
  const { t } = useTranslation();
  const text = useSurveyText();
  return (
    <PrintDocument schoolName={school.name} title={s.title} settings={school.print}>
      <div className="typeset">
        <p>
          {text.audience(s.audience)} · {t("surveys.rate", { answered, invited: s.invited })} ·{" "}
          {t("surveys.closed")}
        </p>
        <p>{t("surveys.resultsNote", { min: s.minGroup })}</p>
        {s.questions.map((q, i) => (
          <Fragment key={i}>
            <h2 dir="auto">
              {i + 1}. {q.text}
            </h2>
            <Counts survey={s} question={q} result={results[i]} />
          </Fragment>
        ))}
      </div>
    </PrintDocument>
  );
}

function Counts({
  survey: s,
  question: q,
  result: r,
}: {
  survey: RunSurvey;
  question: SurveyQuestion;
  result: QuestionResult | undefined;
}) {
  const { t } = useTranslation();
  if (!r || r.kind === "hidden") return <p>{t("surveys.hidden", { min: s.minGroup })}</p>;
  if (r.kind === "texts") return <p>{t("surveys.printWritten", { count: r.answered })}</p>;
  const labels =
    q.kind === "choice"
      ? q.options
      : agreeKeys.slice(0, AGREE_POINTS).map((k) => t(`surveys.agree.${k}`));
  return (
    <table>
      <thead>
        <tr>
          <th>{t("surveys.printAnswer")}</th>
          <th className="text-end">{t("surveys.printCount")}</th>
          <th className="text-end">{t("surveys.printPercent")}</th>
        </tr>
      </thead>
      <tbody>
        {r.counts.map((n, o) => (
          <tr key={o}>
            <td dir="auto">{labels[o]}</td>
            <td className="text-end tabular-nums">{n}</td>
            <td className="text-end tabular-nums">
              {t("surveys.percent", { percent: Math.round((n / r.answered) * 100) })}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
