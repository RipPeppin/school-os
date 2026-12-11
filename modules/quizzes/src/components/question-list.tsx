import type { QuizQuestion } from "@school-os/contract";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { KINDS, emptyDraft, fromQuestion, toQuestion, type Draft } from "../question-draft.ts";
import { QuestionEditor } from "./question-editor.tsx";

/**
 * The questions a teacher writes, for a graded quiz or a practice quiz in a unit (issue 207).
 * `onChange` gets each question, or null while it is unfinished. Practice quizzes leave out essays.
 */
export function QuestionList({
  initial,
  tried,
  essays = true,
  onChange,
}: {
  initial: QuizQuestion[];
  tried: boolean;
  essays?: boolean;
  onChange: (questions: (QuizQuestion | null)[]) => void;
}) {
  const { t } = useTranslation();
  const kinds = essays ? KINDS : KINDS.filter((k) => k !== "essay");
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    initial.length > 0 ? initial.map(fromQuestion) : [emptyDraft()],
  );
  const change = (next: Draft[]) => {
    setDrafts(next);
    onChange(next.map(toQuestion));
  };
  const update = (key: string, patch: Partial<Draft>) =>
    change(drafts.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const shift = (index: number, by: -1 | 1) => {
    const next = [...drafts];
    const [moved] = next.splice(index, 1);
    if (moved) next.splice(index + by, 0, moved);
    change(next);
  };
  return (
    <>
      <ol className="flex flex-col gap-4">
        {drafts.map((d, i) => (
          <li key={d.key}>
            <QuestionEditor
              draft={d}
              number={i + 1}
              kinds={kinds}
              invalid={tried && toQuestion(d) === null}
              onChange={(patch) => update(d.key, patch)}
              controls={
                <div className="flex items-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("quizzes.up", { n: i + 1 })}
                    disabled={i === 0}
                    onClick={() => shift(i, -1)}
                  >
                    <ArrowUpIcon aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("quizzes.down", { n: i + 1 })}
                    disabled={i === drafts.length - 1}
                    onClick={() => shift(i, 1)}
                  >
                    <ArrowDownIcon aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("quizzes.remove", { n: i + 1 })}
                    disabled={drafts.length === 1}
                    onClick={() => change(drafts.filter((x) => x.key !== d.key))}
                  >
                    <XIcon aria-hidden />
                  </Button>
                </div>
              }
            />
          </li>
        ))}
      </ol>
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => change([...drafts, emptyDraft()])}
      >
        <PlusIcon aria-hidden />
        {t("quizzes.addQuestion")}
      </Button>
    </>
  );
}
