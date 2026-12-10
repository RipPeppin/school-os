import { errorKind, type ClassroomPreview, type SkippedRow } from "@school-os/contract";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@school-os/ui/components/alert";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { statusIcon } from "@school-os/ui/lib/icons";

import {
  useAllSections,
  useClassroomCommit,
  useClassroomConnect,
  useClassroomCourses,
  useClassroomPreview,
} from "../hooks.ts";
import { PlanTable } from "./import-files.tsx";

type Problem = Extract<
  NonNullable<ReturnType<typeof useClassroomCourses>["data"]>,
  { kind: "problem" }
>["problem"];

const RECORDS = ["student", "enrolment", "lineItem", "result"] as const;
/** The last part of a Google scope, the key of its plain name ("classroom.rosters.readonly"). */
const scopeKey = (scope: string) => scope.split("/").at(-1)?.replaceAll(".", "_") ?? scope;

/**
 * A teacher's own Google Classroom class into a section they teach (#22): choose the class and the
 * section, decide about students and categories school-os doesn't know, see what will change, import.
 */
export function ClassroomImport({ initialSection }: { initialSection?: string | undefined }) {
  const { t } = useTranslation();
  const courses = useClassroomCourses(true);
  const sections = useAllSections(true);
  const preview = useClassroomPreview();
  const commit = useClassroomCommit();
  const [sectionId, setSectionId] = useState(initialSection);
  const [courseId, setCourseId] = useState<string>();
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const why = (s: SkippedRow) => t(`import.problem.${s.code}`, { detail: s.detail ?? "" });

  const section = sections.data?.find((s) => s.id === sectionId);
  const check = (next: Record<string, string>) => {
    if (!section || !courseId) return;
    setDecisions(next);
    commit.reset();
    preview.mutate({ courseId, sectionId: section.id, decisions: next });
  };
  const decide = (key: string, value: string) => check({ ...decisions, [key]: value });
  const reset = () => {
    setDecisions({});
    preview.reset();
    commit.reset();
  };

  if (courses.isPending || sections.isPending)
    return <output className="block">{t("import.classroom.loading")}</output>;
  if (courses.isError)
    return <QueryError kind={errorKind(courses.error)} onRetry={courses.refetch} />;
  if (sections.isError)
    return <QueryError kind={errorKind(sections.error)} onRetry={sections.refetch} />;
  if (courses.data.kind === "problem") return <ProblemAlert problem={courses.data.problem} />;

  const done = commit.data;
  if (done?.kind === "problem") return <ProblemAlert problem={done.problem} />;
  if (done)
    return (
      <div className="flex flex-col gap-4 rounded-xl border bg-card p-6" aria-live="polite">
        <h2 className="flex items-center gap-2 font-heading text-lg font-semibold">
          <statusIcon.success className="size-5 text-success" aria-hidden />
          {t("import.doneTitle")}
        </h2>
        <ul className="flex flex-col gap-1">
          <li>{t("import.doneCreated", { n: done.report.created })}</li>
          <li>{t("import.doneChanged", { n: done.report.updated })}</li>
          <li>{t("import.doneLeftOut", { n: done.report.rowsSkipped.length })}</li>
        </ul>
        <div>
          <Button variant="outline" onClick={reset}>
            {t("import.classroom.another")}
          </Button>
        </div>
      </div>
    );

  const result = preview.data;
  if (result?.kind === "problem") return <ProblemAlert problem={result.problem} />;
  const plan = result?.preview;

  return (
    <div className="flex flex-col gap-8">
      <PageSection title={t("import.classroom.chooseTitle")}>
        <p className="text-sm text-muted-foreground">{t("import.classroom.help")}</p>
        {courses.data.courses.length === 0 ? (
          <p>{t("import.classroom.noCourses")}</p>
        ) : (
          <FieldGroup>
            <Choice
              label={t("import.classroom.course")}
              placeholder={t("import.classroom.pick")}
              value={courseId}
              options={courses.data.courses.map((c) => ({
                value: c.id,
                label: c.section ? `${c.name} · ${c.section}` : c.name,
              }))}
              onChange={(v) => {
                setCourseId(v);
                reset();
              }}
            />
            <Choice
              label={t("import.classroom.section")}
              placeholder={t("import.classroom.pick")}
              value={sectionId}
              options={sections.data.map((s) => ({ value: s.id, label: s.courseName }))}
              onChange={(v) => {
                setSectionId(v);
                reset();
              }}
            />
          </FieldGroup>
        )}
        <div>
          <Button
            variant={plan ? "outline" : "default"}
            disabled={!section || !courseId || preview.isPending}
            onClick={() => check(decisions)}
          >
            {preview.isPending ? t("import.reading") : t("import.classroom.check")}
          </Button>
        </div>
        {preview.isError && (
          <QueryError kind={errorKind(preview.error)} onRetry={() => check(decisions)} />
        )}
      </PageSection>

      {plan && (
        <>
          <Decisions plan={plan} decisions={decisions} onDecide={decide} />
          <PlanTable changes={plan.changes} records={RECORDS} />
          {plan.rowsSkipped.length > 0 && (
            <PageSection
              title={t("import.classroom.leftOutTitle", { count: plan.rowsSkipped.length })}
            >
              <ul className="flex flex-col divide-y rounded-xl border bg-card">
                {plan.rowsSkipped.map((s, i) => (
                  <li key={`${s.code}-${s.detail}-${i}`} className="p-3">
                    {why(s)}
                  </li>
                ))}
              </ul>
            </PageSection>
          )}
          <div className="sticky bottom-0 flex flex-col gap-3 border-t bg-background py-4">
            <p className="text-sm text-muted-foreground">{t("import.classroom.noMessages")}</p>
            {plan.undecided > 0 && (
              <output className="text-sm">
                {t("import.classroom.undecided", { count: plan.undecided })}
              </output>
            )}
            {commit.isError && <ErrorText>{t("import.failed")}</ErrorText>}
            <div>
              <Button
                disabled={
                  commit.isPending ||
                  plan.undecided > 0 ||
                  !plan.changes.some((c) => c.action !== "skip")
                }
                onClick={() =>
                  section &&
                  courseId &&
                  commit.mutate({ courseId, sectionId: section.id, decisions })
                }
              >
                {commit.isPending ? t("import.importing") : t("import.importRecords")}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** Students and categories school-os doesn't know: each needs a choice before the import. */
function Decisions({
  plan,
  decisions,
  onDecide,
}: {
  plan: ClassroomPreview;
  decisions: Record<string, string>;
  onDecide: (key: string, value: string) => void;
}) {
  const { t } = useTranslation();
  if (!plan.unmatchedStudents.length && !plan.unmatchedCategories.length) return null;
  return (
    <PageSection
      title={t("import.classroom.decideTitle")}
      description={t("import.classroom.decideHelp")}
    >
      <ul className="flex flex-col divide-y rounded-xl border bg-card">
        {plan.unmatchedStudents.map((s) => {
          const key = `student:${s.userId}`;
          return (
            <li key={key} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div>
                <p className="font-medium">
                  <bdi>{s.name}</bdi>
                </p>
                <p className="text-sm text-muted-foreground">
                  {s.email ? <bdi>{s.email}</bdi> : t("import.classroom.noEmail")} ·{" "}
                  {t("import.classroom.notInSchool")}
                </p>
              </div>
              <ToggleGroup
                aria-label={t("import.classroom.studentChoice", { name: s.name })}
                value={decisions[key] ? [decisions[key]] : []}
                onValueChange={(v: string[]) => v[0] && onDecide(key, v[0])}
                variant="outline"
              >
                <ToggleGroupItem value="create">{t("import.classroom.create")}</ToggleGroupItem>
                <ToggleGroupItem value="skip">{t("import.classroom.skip")}</ToggleGroupItem>
              </ToggleGroup>
            </li>
          );
        })}
        {plan.unmatchedCategories.map((c) => {
          const key = `category:${c.id}`;
          return (
            <li key={key} className="p-3">
              <Choice
                label={t("import.classroom.categoryChoice", {
                  name: c.name || t("import.classroom.noCategory"),
                })}
                placeholder={t("import.classroom.pick")}
                value={decisions[key]}
                options={[
                  ...plan.sectionCategories.map((x) => ({ value: x.id, label: x.name })),
                  { value: "skip", label: t("import.classroom.skipWork") },
                ]}
                onChange={(v) => onDecide(key, v)}
              />
            </li>
          );
        })}
      </ul>
    </PageSection>
  );
}

/** Why Classroom can't be read, which permission is missing, and the way to fix it. */
function ProblemAlert({ problem }: { problem: Problem }) {
  const { t } = useTranslation();
  const connect = useClassroomConnect();
  const canConnect =
    problem.kind === "notConnected" ||
    problem.kind === "missingScopes" ||
    problem.kind === "expired";
  return (
    <Alert variant={problem.kind === "unavailable" ? "default" : "destructive"}>
      <statusIcon.destructive aria-hidden />
      <AlertTitle>{t(`import.classroom.problem.${problem.kind}.title`)}</AlertTitle>
      <AlertDescription>
        <p>{t(`import.classroom.problem.${problem.kind}.body`)}</p>
        {problem.kind === "missingScopes" && (
          <ul className="mt-2 list-disc ps-5">
            {problem.missing.map((s) => (
              <li key={s}>{t(`import.classroom.scope.${scopeKey(s)}`, { defaultValue: s })}</li>
            ))}
          </ul>
        )}
        {canConnect && (
          <div className="mt-3 flex flex-col gap-2">
            <div>
              <Button
                disabled={connect.isPending}
                onClick={() => connect.mutate({ returnTo: location.pathname + location.search })}
              >
                {problem.kind === "notConnected"
                  ? t("import.classroom.connect")
                  : t("import.classroom.reconnect")}
              </Button>
            </div>
            {connect.isError && <ErrorText>{t("import.classroom.connectFailed")}</ErrorText>}
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}

function Choice(props: {
  label: string;
  placeholder: string;
  value: string | undefined;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
      <Select
        items={props.options}
        value={props.value ?? null}
        onValueChange={(v) => typeof v === "string" && props.onChange(v)}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={props.placeholder} />
        </SelectTrigger>
        <SelectContent>
          {props.options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
