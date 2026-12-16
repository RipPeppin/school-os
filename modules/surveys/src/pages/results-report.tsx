import { Fragment } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  AGREE_POINTS,
  type QuestionResult,
  type RunSurvey,
  type SurveyQuestion,
} from "@school-os/contract";

import { useSurveyText } from "../text.ts";

export const agreeKeys = [
  "stronglyDisagree",
  "disagree",
  "neutral",
  "agree",
  "stronglyAgree",
] as const;

/**
 * A closed survey's results laid out for paper, shown only when printing: it sits beside the app
 * in <body>, and while it is there printing hides everything else (data-print-report in
 * globals.css). Counts and percentages only, as the CSV: written answers are one person's words, so
 * they are never printed, and hidden questions stay hidden (docs/privacy.md, Surveys).
 */
export function ResultsReport({
  survey: s,
  answered,
  results,
}: {
  survey: RunSurvey;
  answered: number;
  results: QuestionResult[];
}) {
  const { t } = useTranslation();
  const text = useSurveyText();
  return createPortal(
    <article data-print-report className="typeset hidden print:block">
      <h1 dir="auto">{s.title}</h1>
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
    </article>,
    document.body,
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
