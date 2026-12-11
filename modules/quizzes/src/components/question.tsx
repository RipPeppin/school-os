import { blankParts, type QuizAnswer, type QuizQuestionForStudent } from "@school-os/contract";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardContent } from "@school-os/ui/components/card";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { Input } from "@school-os/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Textarea } from "@school-os/ui/components/textarea";

/** One question as the student sees it, with the input for its kind. */
export function Question({
  question: q,
  n,
  answer,
  onChange,
}: {
  question: QuizQuestionForStudent;
  n: number;
  answer: QuizAnswer | undefined;
  onChange: (a: QuizAnswer) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const legend = (
    <legend className="mb-2 flex w-full gap-2 font-medium">
      <span className="flex-1" dir="auto">
        {t("quizzes.questionShort", { n })} {q.kind === "blank" ? t("quizzes.fillIn") : q.prompt}
      </span>
      <span className="shrink-0 text-sm font-normal text-muted-foreground">
        {t("quizzes.pointsShort", { count: q.points })}
      </span>
    </legend>
  );

  return (
    <Card>
      <CardContent>
        <fieldset>
          {legend}
          {q.kind === "choice" && answer?.kind === "choice" && (
            <div className="flex flex-col gap-2">
              {q.multiple && (
                <p className="text-sm text-muted-foreground">{t("quizzes.pickAll")}</p>
              )}
              {q.options.map((option, i) =>
                q.multiple ? (
                  <label key={i} className="flex items-center gap-2">
                    <Checkbox
                      aria-labelledby={`${id}-${i}`}
                      checked={answer.picked.includes(i)}
                      onCheckedChange={(on) =>
                        onChange({
                          kind: "choice",
                          picked: on ? [...answer.picked, i] : answer.picked.filter((p) => p !== i),
                        })
                      }
                    />
                    <span id={`${id}-${i}`} dir="auto">
                      {option}
                    </span>
                  </label>
                ) : (
                  <label key={i} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={id}
                      className="size-4 accent-primary"
                      checked={answer.picked[0] === i}
                      onChange={() => onChange({ kind: "choice", picked: [i] })}
                    />
                    <span dir="auto">{option}</span>
                  </label>
                ),
              )}
            </div>
          )}
          {q.kind === "trueFalse" && answer?.kind === "trueFalse" && (
            <div className="flex gap-6">
              {[true, false].map((value) => (
                <label key={String(value)} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={id}
                    className="size-4 accent-primary"
                    checked={answer.value === value}
                    onChange={() => onChange({ kind: "trueFalse", value })}
                  />
                  {value ? t("quizzes.true") : t("quizzes.false")}
                </label>
              ))}
            </div>
          )}
          {q.kind === "short" && answer?.kind === "short" && (
            <Input
              dir="auto"
              aria-label={t("quizzes.yourAnswer")}
              maxLength={500}
              value={answer.text}
              onChange={(e) => onChange({ kind: "short", text: e.target.value })}
            />
          )}
          {q.kind === "number" && answer?.kind === "number" && (
            <Input
              type="number"
              inputMode="decimal"
              className="max-w-40"
              aria-label={t("quizzes.yourAnswer")}
              defaultValue={answer.value === null ? "" : String(answer.value)}
              onChange={(e) =>
                onChange({
                  kind: "number",
                  value: e.target.value === "" ? null : e.target.valueAsNumber,
                })
              }
            />
          )}
          {q.kind === "essay" && answer?.kind === "essay" && (
            <Textarea
              dir="auto"
              rows={6}
              aria-label={t("quizzes.yourAnswer")}
              maxLength={20000}
              value={answer.text}
              onChange={(e) => onChange({ kind: "essay", text: e.target.value })}
            />
          )}
          {q.kind === "blank" && answer?.kind === "blank" && (
            <p className="leading-10" dir="auto">
              {blankParts(q.prompt).map((part, i) => (
                <span key={i}>
                  {part}
                  {i < answer.texts.length && (
                    <Input
                      dir="auto"
                      className="mx-1 inline-flex w-36 align-baseline"
                      aria-label={t("quizzes.blankN", { n: i + 1 })}
                      maxLength={200}
                      value={answer.texts[i] ?? ""}
                      onChange={(e) =>
                        onChange({
                          kind: "blank",
                          texts: answer.texts.map((x, j) => (j === i ? e.target.value : x)),
                        })
                      }
                    />
                  )}
                </span>
              ))}
            </p>
          )}
          {q.kind === "matching" && answer?.kind === "matching" && (
            <div className="flex flex-col gap-2">
              {q.lefts.map((left, i) => {
                const items = [
                  { value: "", label: t("quizzes.pickMatch") },
                  ...q.rights.map((right, r) => ({ value: String(r), label: right })),
                ];
                return (
                  <div key={i} className="grid items-center gap-2 sm:grid-cols-2">
                    <span id={`${id}-left-${i}`} dir="auto">
                      {left}
                    </span>
                    <Select
                      items={items}
                      value={String(answer.picked[i] ?? "")}
                      onValueChange={(v) =>
                        onChange({
                          kind: "matching",
                          picked: answer.picked.map((p, j) =>
                            j === i ? (v === "" || v === null ? null : Number(v)) : p,
                          ),
                        })
                      }
                    >
                      <SelectTrigger aria-labelledby={`${id}-left-${i}`} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {items.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
            </div>
          )}
        </fieldset>
      </CardContent>
    </Card>
  );
}
