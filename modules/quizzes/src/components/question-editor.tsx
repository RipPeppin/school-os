import { QUIZ_OPTIONS, QUIZ_PAIRS } from "@school-os/contract";
import { PlusIcon, XIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import { Checkbox } from "@school-os/ui/components/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Textarea } from "@school-os/ui/components/textarea";
import type { Draft, Kind } from "../question-draft.ts";

/** One question's card: its kind, points and prompt, then the answer fields for that kind. */
export function QuestionEditor({
  draft,
  number,
  kinds,
  invalid,
  onChange,
  controls,
}: {
  draft: Draft;
  number: number;
  kinds: readonly Kind[];
  invalid: boolean;
  onChange: (change: Partial<Draft>) => void;
  controls: ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  const kindLabel = (k: Kind) => t(`quizzes.kind.${k}`);
  const setOption = (i: number, change: Partial<Draft["options"][number]>) =>
    onChange({ options: draft.options.map((o, j) => (j === i ? { ...o, ...change } : o)) });
  const setPair = (i: number, change: Partial<Draft["pairs"][number]>) =>
    onChange({ pairs: draft.pairs.map((p, j) => (j === i ? { ...p, ...change } : p)) });

  return (
    <Card>
      <CardContent>
        <FieldGroup>
          <div className="flex items-center gap-2">
            <h3 className="flex-1 font-heading font-bold">
              {t("quizzes.question", { n: number })}
            </h3>
            {controls}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_8rem]">
            <Field>
              <FieldLabel htmlFor={`${id}-kind`}>{t("quizzes.kindLabel")}</FieldLabel>
              <Select
                items={kinds.map((k) => ({ value: k, label: kindLabel(k) }))}
                value={draft.kind}
                onValueChange={(v) => {
                  const kind = kinds.find((k) => k === v);
                  if (kind) onChange({ kind });
                }}
              >
                <SelectTrigger
                  id={`${id}-kind`}
                  aria-describedby={invalid ? `${id}-error` : undefined}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {kinds.map((k) => (
                    <SelectItem key={k} value={k}>
                      {kindLabel(k)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-points`}>{t("quizzes.points")}</FieldLabel>
              <Input
                id={`${id}-points`}
                type="number"
                inputMode="decimal"
                value={draft.points}
                onChange={(e) => onChange({ points: e.target.value })}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${id}-prompt`}>{t("quizzes.prompt")}</FieldLabel>
            <Textarea
              id={`${id}-prompt`}
              dir="auto"
              rows={2}
              value={draft.prompt}
              // So focus goes to the empty prompt, not to the box above it.
              aria-invalid={(invalid && !draft.prompt.trim()) || undefined}
              aria-describedby={
                [draft.kind === "blank" && `${id}-prompt-help`, invalid && `${id}-error`]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              onChange={(e) => onChange({ prompt: e.target.value })}
            />
            {draft.kind === "blank" && (
              <FieldDescription id={`${id}-prompt-help`}>{t("quizzes.blankHelp")}</FieldDescription>
            )}
            {draft.kind === "essay" && (
              <FieldDescription>{t("quizzes.essayHelp")}</FieldDescription>
            )}
          </Field>

          {draft.kind === "choice" && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t("quizzes.options")}</legend>
              {draft.options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Checkbox
                    checked={o.right}
                    aria-label={t("quizzes.rightOption", { n: i + 1 })}
                    onCheckedChange={(right) => setOption(i, { right })}
                  />
                  <Input
                    dir="auto"
                    aria-label={t("quizzes.option", { n: i + 1 })}
                    value={o.text}
                    onChange={(e) => setOption(i, { text: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("quizzes.removeOption", { n: i + 1 })}
                    disabled={draft.options.length <= QUIZ_OPTIONS.min}
                    onClick={() => onChange({ options: draft.options.filter((_, j) => j !== i) })}
                  >
                    <XIcon aria-hidden />
                  </Button>
                </div>
              ))}
              <p className="text-sm text-muted-foreground">{t("quizzes.optionsHelp")}</p>
              {draft.options.length < QUIZ_OPTIONS.max && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  onClick={() =>
                    onChange({ options: [...draft.options, { text: "", right: false }] })
                  }
                >
                  <PlusIcon aria-hidden />
                  {t("quizzes.addOption")}
                </Button>
              )}
            </fieldset>
          )}
          {draft.kind === "trueFalse" && (
            <Field>
              <FieldLabel htmlFor={`${id}-tf`}>{t("quizzes.rightAnswer")}</FieldLabel>
              <Select
                items={[
                  { value: "true", label: t("quizzes.true") },
                  { value: "false", label: t("quizzes.false") },
                ]}
                value={String(draft.trueIsRight)}
                onValueChange={(v) => onChange({ trueIsRight: v === "true" })}
              >
                <SelectTrigger id={`${id}-tf`} className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="true">{t("quizzes.true")}</SelectItem>
                  <SelectItem value="false">{t("quizzes.false")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          )}
          {draft.kind === "short" && (
            <Field>
              <FieldLabel htmlFor={`${id}-accepted`}>{t("quizzes.accepted")}</FieldLabel>
              <Textarea
                id={`${id}-accepted`}
                dir="auto"
                rows={3}
                value={draft.accepted}
                aria-describedby={`${id}-accepted-help`}
                onChange={(e) => onChange({ accepted: e.target.value })}
              />
              <p id={`${id}-accepted-help`} className="text-sm text-muted-foreground">
                {t("quizzes.acceptedHelp")}
              </p>
            </Field>
          )}
          {draft.kind === "number" && (
            <div className="grid grid-cols-2 gap-4 sm:max-w-sm">
              <Field>
                <FieldLabel htmlFor={`${id}-answer`}>{t("quizzes.rightAnswer")}</FieldLabel>
                <Input
                  id={`${id}-answer`}
                  type="number"
                  inputMode="decimal"
                  value={draft.answer}
                  onChange={(e) => onChange({ answer: e.target.value })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-tolerance`}>{t("quizzes.tolerance")}</FieldLabel>
                <Input
                  id={`${id}-tolerance`}
                  type="number"
                  inputMode="decimal"
                  value={draft.tolerance}
                  onChange={(e) => onChange({ tolerance: e.target.value })}
                />
              </Field>
            </div>
          )}
          {draft.kind === "matching" && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t("quizzes.pairs")}</legend>
              {draft.pairs.map((p, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input
                    dir="auto"
                    aria-label={t("quizzes.pairLeft", { n: i + 1 })}
                    value={p.left}
                    onChange={(e) => setPair(i, { left: e.target.value })}
                  />
                  <Input
                    dir="auto"
                    aria-label={t("quizzes.pairRight", { n: i + 1 })}
                    value={p.right}
                    onChange={(e) => setPair(i, { right: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("quizzes.removePair", { n: i + 1 })}
                    disabled={draft.pairs.length <= QUIZ_PAIRS.min}
                    onClick={() => onChange({ pairs: draft.pairs.filter((_, j) => j !== i) })}
                  >
                    <XIcon aria-hidden />
                  </Button>
                </div>
              ))}
              <p className="text-sm text-muted-foreground">{t("quizzes.pairsHelp")}</p>
              {draft.pairs.length < QUIZ_PAIRS.max && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  onClick={() => onChange({ pairs: [...draft.pairs, { left: "", right: "" }] })}
                >
                  <PlusIcon aria-hidden />
                  {t("quizzes.addPair")}
                </Button>
              )}
            </fieldset>
          )}
          {invalid && (
            <FieldError id={`${id}-error`}>{t(`quizzes.unfinished.${draft.kind}`)}</FieldError>
          )}
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
