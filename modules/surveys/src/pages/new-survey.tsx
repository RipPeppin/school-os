import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorKind, type SurveyAudience, type SurveyQuestion } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@school-os/ui/components/sheet";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { gradeName } from "@school-os/ui/lib/format";

import { useCreateSurvey, useMe } from "../hooks.ts";

const kinds = ["agree", "choice", "short", "long"] as const;
const audiences = ["families", "students", "staff"] as const;
const grades = Array.from({ length: 13 }, (_, i) => i);
type Kind = (typeof kinds)[number];
/** A question being written: choice options as one per line until it is sent. */
type Draft = { kind: Kind; text: string; options: string };

const blank = (): Draft => ({ kind: "agree", text: "", options: "" });

const toQuestion = (d: Draft): SurveyQuestion =>
  d.kind === "choice"
    ? {
        kind: "choice",
        text: d.text,
        options: d.options
          .split("\n")
          .map((o) => o.trim())
          .filter(Boolean),
      }
    : { kind: d.kind, text: d.text };

/** Writing and sending a survey: who is asked, the last day, and the questions (issue 484). */
export function NewSurveySheet({
  open,
  youngestGrade,
  namedStudents,
  onClose,
}: {
  open: boolean;
  /** The school's youngest grade whose students may be asked; null means any (issue 516). */
  youngestGrade: number | null;
  /** May students be asked in a named survey (issue 594)? */
  namedStudents: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const today = useMe().data?.today ?? "";
  const create = useCreateSurvey();
  const [title, setTitle] = useState("");
  const [who, setWho] = useState<SurveyAudience["kind"]>("families");
  const [chosen, setChosen] = useState<number[]>([]);
  const [wantsNames, setWantsNames] = useState(false);
  const [closesOn, setClosesOn] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([blank()]);
  // Students younger than the school allows aren't offered; their families still are.
  const limit = who === "students" ? (youngestGrade ?? 0) : 0;
  const offered = (gs: number[]) => gs.filter((g) => g >= limit);
  // The school may keep student surveys anonymous; the server checks it too.
  const canName = who !== "students" || namedStudents;
  const named = wantsNames && canName;
  const change = (i: number, d: Partial<Draft>) =>
    setDrafts((all) => all.map((old, j) => (j === i ? { ...old, ...d } : old)));

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="sm:max-w-xl">
        <form
          className="flex h-full flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (create.isPending) return;
            const audience: SurveyAudience =
              who === "staff" ? { kind: "staff" } : { kind: who, grades: offered(chosen) };
            create.mutate(
              { title, audience, named, closesOn, questions: drafts.map(toQuestion) },
              {
                onSuccess: ({ invited }) => {
                  toast.add({ title: t("surveys.sentTo", { count: invited }) });
                  setTitle("");
                  setWantsNames(false);
                  setDrafts([blank()]);
                  onClose();
                },
              },
            );
          }}
        >
          <SheetHeader>
            <SheetTitle>{t("surveys.new")}</SheetTitle>
            <SheetDescription>{t("surveys.newNote")}</SheetDescription>
          </SheetHeader>
          <FieldGroup className="flex-1 overflow-y-auto px-4">
            <Field>
              <FieldLabel htmlFor="survey-title">{t("surveys.titleLabel")}</FieldLabel>
              <Input
                id="survey-title"
                dir="auto"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel id="survey-who">{t("surveys.who")}</FieldLabel>
              <ToggleGroup
                aria-labelledby="survey-who"
                variant="outline"
                className="flex w-full flex-wrap"
                value={[who]}
                onValueChange={(v) => setWho((w) => audiences.find((a) => a === v[0]) ?? w)}
              >
                {audiences.map((a) => (
                  <ToggleGroupItem key={a} value={a}>
                    {t(`surveys.audience.${a}`)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
            {who !== "staff" && (
              <Field>
                <FieldLabel id="survey-grades">{t("surveys.grades")}</FieldLabel>
                <ToggleGroup
                  aria-labelledby="survey-grades"
                  multiple
                  variant="outline"
                  className="flex w-full flex-wrap"
                  value={offered(chosen).map(String)}
                  onValueChange={(v) => setChosen(v.map(Number).toSorted((a, b) => a - b))}
                >
                  {offered(grades).map((g) => (
                    <ToggleGroupItem key={g} value={String(g)} aria-label={gradeName(g)}>
                      {g === 0 ? t("surveys.k") : g}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <FieldDescription>
                  {t("surveys.gradesHelp")}
                  {limit > 0 && ` ${t("surveys.rules.youngestNote", { grade: gradeName(limit) })}`}
                </FieldDescription>
              </Field>
            )}
            <Field>
              <FieldLabel id="survey-named">{t("surveys.names")}</FieldLabel>
              <ToggleGroup
                aria-labelledby="survey-named"
                aria-describedby="survey-named-help"
                variant="outline"
                className="flex w-full flex-wrap"
                value={[named ? "named" : "anonymous"]}
                onValueChange={(v) => v[0] && setWantsNames(v[0] === "named")}
              >
                <ToggleGroupItem value="anonymous">{t("surveys.anonymous")}</ToggleGroupItem>
                <ToggleGroupItem value="named" disabled={!canName}>
                  {t("surveys.named")}
                </ToggleGroupItem>
              </ToggleGroup>
              <FieldDescription id="survey-named-help" aria-live="polite">
                {t(named ? "surveys.namedHelp" : "surveys.anonymousHelp")}
                {!canName && ` ${t("surveys.noNamedStudents")}`}
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="survey-closes">{t("surveys.lastDay")}</FieldLabel>
              <Input
                id="survey-closes"
                type="date"
                required
                min={today}
                className="w-auto self-start"
                value={closesOn}
                onChange={(e) => setClosesOn(e.target.value)}
              />
            </Field>
            {drafts.map((d, i) => (
              <FieldSet key={i} className="rounded-xl border p-3">
                <FieldLegend variant="label">{t("surveys.questionN", { n: i + 1 })}</FieldLegend>
                <ToggleGroup
                  aria-label={t("surveys.kindLabel")}
                  variant="outline"
                  className="flex w-full flex-wrap"
                  value={[d.kind]}
                  onValueChange={(v) =>
                    change(i, { kind: kinds.find((k) => k === v[0]) ?? d.kind })
                  }
                >
                  {kinds.map((k) => (
                    <ToggleGroupItem key={k} value={k}>
                      {t(`surveys.kind.${k}`)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <Field>
                  <FieldLabel htmlFor={`survey-text-${i}`}>{t("surveys.questionText")}</FieldLabel>
                  <Input
                    id={`survey-text-${i}`}
                    dir="auto"
                    required
                    maxLength={500}
                    value={d.text}
                    onChange={(e) => change(i, { text: e.target.value })}
                  />
                </Field>
                {d.kind === "choice" && (
                  <Field>
                    <FieldLabel htmlFor={`survey-options-${i}`}>{t("surveys.options")}</FieldLabel>
                    <Textarea
                      id={`survey-options-${i}`}
                      dir="auto"
                      required
                      rows={3}
                      value={d.options}
                      onChange={(e) => change(i, { options: e.target.value })}
                    />
                    <FieldDescription>{t("surveys.optionsHelp")}</FieldDescription>
                  </Field>
                )}
                {drafts.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="self-start"
                    onClick={() => setDrafts((all) => all.filter((_, j) => j !== i))}
                  >
                    {t("surveys.removeQuestion", { n: i + 1 })}
                  </Button>
                )}
              </FieldSet>
            ))}
            <Button
              type="button"
              variant="outline"
              className="self-start"
              disabled={drafts.length >= 50}
              onClick={() => setDrafts((all) => [...all, blank()])}
            >
              {t("surveys.addQuestion")}
            </Button>
          </FieldGroup>
          <SheetFooter>
            {create.isError && (
              <ErrorText>
                {t(
                  errorKind(create.error) === "badRequest"
                    ? "surveys.checkForm"
                    : "surveys.notSaved",
                )}
              </ErrorText>
            )}
            <Button type="submit" loading={create.isPending}>
              {t("surveys.sendSurvey")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
