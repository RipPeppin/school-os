import type { QuestionResult, SurveyQuestion } from "@school-os/contract";
import { toCsv } from "@school-os/ui/lib/csv";

type Labels = {
  /** The agree scale's points, in order. */
  agree: string[];
  /** In place of written answers, which are never exported. */
  written: string;
  /** For a question too few people answered, or, in a named survey, nobody. */
  hidden: string;
};

/**
 * A closed survey's results as CSV: how many picked each point or option and the percentage, per
 * question. Written answers are left out, only how many wrote one: each is one person's answer
 * (docs/privacy.md, Surveys). Hidden questions stay hidden. A named survey exports the same counts, no names.
 */
export function resultsCsv(questions: SurveyQuestion[], results: QuestionResult[], labels: Labels) {
  const rows = questions.flatMap((q, i) => {
    const r = results[i];
    const row = (answer: string, count: number | null, percent: number | null) => [
      i + 1,
      q.text,
      answer,
      count,
      percent,
    ];
    if (!r || r.kind === "hidden") return [row(labels.hidden, null, null)];
    if (r.kind === "texts") return [row(labels.written, r.answered, null)];
    const options = q.kind === "choice" ? q.options : labels.agree;
    return r.counts.map((n, o) => row(options[o] ?? "", n, Math.round((n / r.answered) * 100)));
  });
  return toCsv([["question_number", "question", "answer", "count", "percent"], ...rows]);
}
