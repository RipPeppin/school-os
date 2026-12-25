import { useSourceTarget } from "@school-os/ui/lib/source-target";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AGREE_POINTS,
  errorKind,
  hasFullAccess,
  holds,
  type NamedAnswers,
  type QuestionResult,
  type RunSurvey,
  type SurveyResults,
  type Survey,
  type SurveyAnswer,
  SURVEY_KEPT_YEARS,
} from "@school-os/contract";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { ErrorText } from "@school-os/ui/components/error-text";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { PrintButton, PrintPlaceholder } from "@school-os/ui/components/print";
import { QueryError } from "@school-os/ui/components/query-error";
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
import { downloadCsv } from "@school-os/ui/lib/csv";
import { shortDate } from "@school-os/ui/lib/format";

import {
  useAnswerSurvey,
  useCloseSurvey,
  useMe,
  usePrintSettings,
  useRefreshForPrint,
  useSurveyResults,
  useSurveys,
} from "../hooks.ts";
import { resultsCsv } from "../csv.ts";
import { useSurveyText } from "../text.ts";
import { NewSurveySheet } from "./new-survey.tsx";
import { agreeKeys, ResultsReport } from "./results-report.tsx";
import { SurveyRulesSection } from "./survey-rules.tsx";

/** Surveys to answer, and for staff who run surveys, sending them and reading their counts (issue 484). */
export function SurveysPage() {
  const target = useSourceTarget();
  const { t } = useTranslation();
  const me = useMe();
  const data = useSurveys();
  const runs = me.data ? holds(me.data.person, "runSurveys") : false;
  // Full access only, as the server checks: the rules bind whoever runs surveys.
  const setsRules = me.data ? hasFullAccess(me.data.person) : false;
  const rules = data.data?.rules;
  const [answering, setAnswering] = useState<Survey>();
  const [results, setResults] = useState<RunSurvey>();
  const [creating, setCreating] = useState(false);

  return (
    <Page width="narrow">
      <PageHeader
        title={t("surveys.title")}
        description={t("surveys.description")}
        actions={runs && <Button onClick={() => setCreating(true)}>{t("surveys.new")}</Button>}
      />
      {data.isPending && <ListSkeleton announce />}
      {data.isLoadingError && <QueryError kind={errorKind(data.error)} onRetry={data.refetch} />}
      {data.data && (
        <PageSection title={t("surveys.toAnswer")}>
          {data.data.toAnswer.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("surveys.noneToAnswer")}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.data.toAnswer.map((s) => (
                <li key={s.id} {...target("survey-" + s.id)}>
                  <SurveyCard
                    survey={s}
                    names={t(s.named ? "surveys.yourNameShows" : "surveys.anonymous")}
                  >
                    <Button onClick={() => setAnswering(s)}>{t("surveys.answer")}</Button>
                  </SurveyCard>
                </li>
              ))}
            </ul>
          )}
        </PageSection>
      )}
      {data.data && runs && (
        <PageSection title={t("surveys.sent")}>
          {data.data.run.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("surveys.noneSent")}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.data.run.map((s) => (
                <li key={s.id} {...target("sent-" + s.id)}>
                  <RunCard survey={s} onResults={() => setResults(s)} />
                </li>
              ))}
            </ul>
          )}
        </PageSection>
      )}
      {rules && setsRules && <SurveyRulesSection saved={rules} />}
      {answering && <AnswerSheet survey={answering} onClose={() => setAnswering(undefined)} />}
      <ResultsSheet survey={results} onClose={() => setResults(undefined)} />
      {runs && (
        <NewSurveySheet
          open={creating}
          youngestGrade={rules?.youngestGrade ?? null}
          namedStudents={rules?.namedStudents ?? false}
          onClose={() => setCreating(false)}
        />
      )}
    </Page>
  );
}

function SurveyCard({
  survey: s,
  names,
  children,
}: {
  survey: Survey;
  /** Whether answers carry names, in the reader's terms. */
  names: string;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <article className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-col gap-1">
        <h3 dir="auto" className="font-medium">
          {s.title}
        </h3>
        <p className="text-sm text-muted-foreground">
          {s.closed ? t("surveys.closed") : t("surveys.closesOn", { date: shortDate(s.closesOn) })}
          {" · "}
          {t("surveys.questions", { count: s.questions.length })}
          {" · "}
          {names}
        </p>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </article>
  );
}

function RunCard({ survey: s, onResults }: { survey: RunSurvey; onResults: () => void }) {
  const { t } = useTranslation();
  const text = useSurveyText();
  const close = useCloseSurvey();
  const [confirming, setConfirming] = useState(false);
  return (
    <SurveyCard survey={s} names={t(s.named ? "surveys.named" : "surveys.anonymous")}>
      <div className="flex w-full flex-wrap items-center gap-2">
        <Badge variant="secondary">{text.audience(s.audience)}</Badge>
        <span className="text-sm">
          {t("surveys.rate", { answered: s.answered, invited: s.invited })}
        </span>
      </div>
      {s.closed ? (
        <Button variant="outline" onClick={onResults}>
          {t("surveys.results")}
        </Button>
      ) : (
        <Button variant="outline" onClick={() => setConfirming(true)}>
          {t("surveys.closeNow")}
        </Button>
      )}
      {/* Closing can't be undone, so it asks first, saying who hasn't answered yet. */}
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("surveys.closeTitle")}</DialogTitle>
            <DialogDescription>
              {t("surveys.closeNote", { count: s.invited - s.answered })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {t("surveys.keepOpen")}
            </Button>
            <Button
              loading={close.isPending}
              onClick={() =>
                close.mutate(
                  { id: s.id },
                  {
                    onSuccess: () => {
                      setConfirming(false);
                      toast.add({ title: t("surveys.closedNow") });
                    },
                    onError: () => toast.add({ type: "error", title: t("surveys.notSaved") }),
                  },
                )
              }
            >
              {t("surveys.closeNow")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SurveyCard>
  );
}

/** The last day a survey is kept: the server deletes it SURVEY_KEPT_YEARS after its last day. */
function deletedAfter(closesOn: string) {
  const day = new Date(`${closesOn}T00:00:00Z`);
  day.setUTCFullYear(day.getUTCFullYear() + SURVEY_KEPT_YEARS);
  return day.toISOString().slice(0, 10);
}

function AnswerSheet({ survey: s, onClose }: { survey: Survey; onClose: () => void }) {
  const { t } = useTranslation();
  const send = useAnswerSurvey();
  const [answers, setAnswers] = useState<SurveyAnswer[]>(() => s.questions.map(() => null));
  const set = (i: number, a: SurveyAnswer) =>
    setAnswers((all) => all.map((old, j) => (j === i ? a : old)));

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent>
        <form
          className="flex h-full flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (send.isPending) return;
            send.mutate(
              { id: s.id, answers, named: s.named },
              {
                onSuccess: () => {
                  toast.add({ title: t("surveys.thanks") });
                  onClose();
                },
              },
            );
          }}
        >
          <SheetHeader className="pe-12">
            <SheetTitle dir="auto">{s.title}</SheetTitle>
            <SheetDescription className={s.named ? "font-medium text-foreground" : ""}>
              {t(s.named ? "surveys.namedNote" : "surveys.anonymousNote")}
            </SheetDescription>
          </SheetHeader>
          <FieldGroup className="flex-1 overflow-y-auto px-4">
            {s.questions.map((q, i) => {
              const id = `survey-q-${i}`;
              const label = (
                <span dir="auto">
                  {i + 1}. {q.text}
                </span>
              );
              if (q.kind === "agree" || q.kind === "choice") {
                const options =
                  q.kind === "agree" ? agreeKeys.map((k) => t(`surveys.agree.${k}`)) : q.options;
                return (
                  <FieldSet key={i}>
                    <FieldLegend variant="label">{label}</FieldLegend>
                    {options.map((option, o) => (
                      <label key={o} className="flex items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name={id}
                          className="size-4 accent-primary"
                          checked={answers[i] === o}
                          onChange={() => set(i, o)}
                        />
                        <span dir="auto">{option}</span>
                      </label>
                    ))}
                  </FieldSet>
                );
              }
              return (
                <Field key={i}>
                  <FieldLabel htmlFor={id}>{label}</FieldLabel>
                  {q.kind === "short" ? (
                    <Input
                      id={id}
                      dir="auto"
                      maxLength={500}
                      onChange={(e) => set(i, e.target.value)}
                    />
                  ) : (
                    <Textarea
                      id={id}
                      dir="auto"
                      rows={4}
                      maxLength={5000}
                      onChange={(e) => set(i, e.target.value)}
                    />
                  )}
                </Field>
              );
            })}
          </FieldGroup>
          <SheetFooter>
            {send.isError && (
              <ErrorText>
                {t(
                  errorKind(send.error) === "conflict"
                    ? "surveys.already"
                    : errorKind(send.error) === "badRequest"
                      ? "surveys.outdated"
                      : "surveys.notSent",
                )}
              </ErrorText>
            )}
            <Button type="submit" loading={send.isPending}>
              {t("surveys.send")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function ResultsSheet({
  survey: s,
  onClose,
}: {
  survey: RunSurvey | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const text = useSurveyText();
  const data = useSurveyResults(s?.id);
  // A failed refresh, such as access just taken away, shows and prints nothing it had before.
  const r = data.isError ? undefined : data.data;
  const download = () => {
    if (!s || r?.kind !== "shown") return;
    const csv = resultsCsv(s.questions, r.questions, {
      agree: agreeKeys.map((k) => t(`surveys.agree.${k}`)),
      written: t("surveys.csvWritten"),
      hidden: t(s.named ? "surveys.nobody" : "surveys.csvHidden"),
    });
    downloadCsv(`survey-results-${s.closesOn}.csv`, csv);
  };
  return (
    <Sheet open={s !== undefined} onOpenChange={(o) => !o && onClose()}>
      <SheetContent>
        <SheetHeader className="pe-12">
          <SheetTitle dir="auto">{s?.title}</SheetTitle>
          <SheetDescription>
            {s?.named ? t("surveys.resultsNamed") : t("surveys.resultsNote", { min: s?.minGroup })}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-4 pb-4">
          {data.isError && <QueryError kind={errorKind(data.error)} onRetry={data.refetch} />}
          {r?.kind === "open" && <p className="text-sm">{t("surveys.stillOpen")}</p>}
          {r?.kind === "tooFew" && (
            <p className="text-sm">
              {s?.named
                ? t("surveys.nobody")
                : t("surveys.tooFew", { answered: r.answered, min: s?.minGroup })}
            </p>
          )}
          {r?.kind === "shown" &&
            s &&
            r.questions.map((result, i) => (
              <Result
                key={i}
                number={i + 1}
                survey={s}
                index={i}
                result={result}
                people={r.people}
              />
            ))}
        </div>
        {s && (
          <SheetFooter>
            <p className="text-sm text-muted-foreground">
              {t("surveys.keptUntil", { date: text.longDate(deletedAfter(s.closesOn)) })}
            </p>
            {r?.kind === "shown" && (
              <>
                <Button variant="outline" onClick={download}>
                  {t("surveys.downloadCsv")}
                </Button>
                <ResultsPrint survey={s} results={r} />
              </>
            )}
          </SheetFooter>
        )}
        {/* Without results to print, paper still carries only the report's note, never the app
            behind the sheet with what it last showed (issue 672). */}
        {s && r?.kind !== "shown" && <PrintPlaceholder />}
      </SheetContent>
    </Sheet>
  );
}

/**
 * Print, and what it prints. Mounted when results show, so the school's print settings are asked
 * for afresh each time results open (issue 672).
 */
function ResultsPrint({
  survey,
  results,
}: {
  survey: RunSurvey;
  results: Extract<SurveyResults, { kind: "shown" }>;
}) {
  const me = useMe().data;
  const print = usePrintSettings();
  const refreshForPrint = useRefreshForPrint();
  return (
    <>
      <PrintButton disabled={print === "loading"} refresh={refreshForPrint} />
      {me && (
        <ResultsReport
          schoolName={me.school.name}
          settings={print}
          survey={survey}
          answered={results.answered}
          results={results.questions}
        />
      )}
    </>
  );
}

function Result({
  number,
  survey,
  index,
  result,
  people,
}: {
  number: number;
  survey: RunSurvey;
  index: number;
  result: QuestionResult;
  /** Who answered what, for a named survey; empty for an anonymous one. */
  people: NamedAnswers[];
}) {
  const { t } = useTranslation();
  const { personName } = useSurveyText();
  const q = survey.questions[index];
  if (!q) return null;
  const heading = (
    <h3 dir="auto" className="font-medium">
      {number}. {q.text}
    </h3>
  );
  const labels =
    q.kind === "choice"
      ? q.options
      : agreeKeys.slice(0, AGREE_POINTS).map((k) => t(`surveys.agree.${k}`));
  const byName = survey.named && (
    <ul className="flex flex-col gap-2" aria-label={t("surveys.byName")}>
      {people.map(({ person, answers }) => {
        const a = answers[index] ?? null;
        return (
          a !== null && (
            <li key={person.id} className="flex flex-col rounded-lg border p-2 text-sm">
              <span dir="auto" className="font-medium">
                {personName(person)}
              </span>
              <span dir="auto" className="wrap-anywhere whitespace-pre-wrap">
                {typeof a === "number" ? labels[a] : a}
              </span>
            </li>
          )
        );
      })}
    </ul>
  );
  switch (result.kind) {
    case "hidden":
      return (
        <section className="flex flex-col gap-2">
          {heading}
          <p className="text-sm text-muted-foreground">
            {survey.named ? t("surveys.nobody") : t("surveys.hidden", { min: survey.minGroup })}
          </p>
        </section>
      );
    case "texts":
      return (
        <section className="flex flex-col gap-2">
          {heading}
          {byName || (
            <ul className="flex flex-col gap-2">
              {result.texts.map((text, i) => (
                <li
                  key={i}
                  dir="auto"
                  className="rounded-lg border p-2 text-sm whitespace-pre-wrap"
                >
                  {text}
                </li>
              ))}
            </ul>
          )}
        </section>
      );
    case "counts":
      break;
  }
  return (
    <section className="flex flex-col gap-2">
      {heading}
      <ul className="flex flex-col gap-1 text-sm">
        {result.counts.map((n, i) => {
          const percent = Math.round((n / result.answered) * 100);
          return (
            <li key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-3">
              <span dir="auto">{labels[i]}</span>
              <span className="h-2 rounded-full bg-muted" aria-hidden="true">
                <span
                  className="block h-2 rounded-full bg-primary"
                  style={{ inlineSize: `${percent}%` }}
                />
              </span>
              <span className="tabular-nums">
                {t("surveys.countPercent", { count: n, percent })}
              </span>
            </li>
          );
        })}
      </ul>
      {byName}
    </section>
  );
}
