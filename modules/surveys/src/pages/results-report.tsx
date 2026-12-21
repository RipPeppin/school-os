import { type ComponentProps, Fragment } from "react";
import { useTranslation } from "react-i18next";
import {
  AGREE_POINTS,
  type QuestionResult,
  type RunSurvey,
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
 * A closed survey's results laid out for paper (PrintDocument). Counts and percentages only, as the
 * CSV: written answers are one person's words, so they are never printed, nor are names, and hidden
 * questions stay hidden (docs/privacy.md, Surveys). An anonymous survey's group totals aren't personal
 * data; a named one shows groups of any size, so it carries the confidentiality line.
 */
export function ResultsReport({
  schoolName,
  settings,
  survey: s,
  answered,
  results,
}: {
  schoolName: string;
  settings: ComponentProps<typeof PrintDocument>["settings"];
  survey: RunSurvey;
  answered: number;
  results: QuestionResult[];
}) {
  const { t } = useTranslation();
  const text = useSurveyText();
  return (
    <PrintDocument
      schoolName={schoolName}
      title={s.title}
      settings={settings}
      personalData={s.named}
    >
      <div className="typeset">
        <p>
          {text.audience(s.audience)} · {t("surveys.rate", { answered, invited: s.invited })} ·{" "}
          {t("surveys.closed")}
        </p>
        <p>{s.named ? t("surveys.printNamed") : t("surveys.resultsNote", { min: s.minGroup })}</p>
        {s.questions.map((q, i) => (
          <Fragment key={i}>
            <Counts survey={s} question={q} number={i + 1} result={results[i]} />
          </Fragment>
        ))}
      </div>
    </PrintDocument>
  );
}

function Counts({
  survey: s,
  question: q,
  number,
  result: r,
}: {
  survey: RunSurvey;
  question: SurveyQuestion;
  number: number;
  result: QuestionResult | undefined;
}) {
  const { t } = useTranslation();
  const heading = `${number}. ${q.text}`;
  if (!r || r.kind === "hidden" || r.kind === "texts")
    return (
      <>
        <h2 dir="auto">{heading}</h2>
        <p>
          {!r || r.kind === "hidden"
            ? s.named
              ? t("surveys.nobody")
              : t("surveys.hidden", { min: s.minGroup })
            : t("surveys.printWritten", { count: r.answered })}
        </p>
      </>
    );
  const labels =
    q.kind === "choice"
      ? q.options
      : agreeKeys.slice(0, AGREE_POINTS).map((k) => t(`surveys.agree.${k}`));
  return (
    <table>
      <thead>
        {/* The question heads its table, so a page the table runs onto still says which it is. */}
        <tr>
          <th
            colSpan={3}
            dir="auto"
            className="text-start text-base font-semibold [overflow-wrap:anywhere] whitespace-normal"
          >
            {heading}
          </th>
        </tr>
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
