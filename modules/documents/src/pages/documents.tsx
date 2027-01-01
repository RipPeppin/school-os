import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorKind, type ReceivedSlip, type SentSlip, type TripDetails } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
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
import { QueryError } from "@school-os/ui/components/query-error";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@school-os/ui/components/sheet";
import { toast } from "@school-os/ui/components/toast";
import { clockTime, longDate, personName } from "@school-os/ui/lib/format";
import { useSourceTarget } from "@school-os/ui/lib/source-target";
import { useAnswerSlip, useDocuments, useMe, useRemind, useSetRules } from "../hooks.ts";
import { TripEditor } from "./trip-editor.tsx";

type OpenSheet =
  | { kind: "new" }
  | { kind: "edit"; slip: SentSlip }
  | { kind: "answer"; slip: ReceivedSlip }
  | { kind: "responses"; id: string };

export function DocumentsPage() {
  const { t } = useTranslation();
  const target = useSourceTarget();
  const me = useMe();
  const query = useDocuments();
  const data = query.data;
  const [open, setOpen] = useState<OpenSheet>();
  const close = () => setOpen(undefined);
  const responses =
    open?.kind === "responses" ? data?.sent.find((s) => s.id === open.id) : undefined;
  const roles = me.data?.person.roles;
  return (
    <Page width="narrow">
      <PageHeader
        title={t("documents.title")}
        actions={
          !!data?.sections.length && (
            <Button onClick={() => setOpen({ kind: "new" })}>{t("documents.new")}</Button>
          )
        }
      />
      {query.isPending && <ListSkeleton announce />}
      {query.isLoadingError && <QueryError kind={errorKind(query.error)} onRetry={query.refetch} />}
      {data && roles?.includes("parent") && (
        <PageSection title={t("documents.family")}>
          {!data.received.length && (
            <p className="text-sm text-muted-foreground">{t("documents.emptyFamily")}</p>
          )}
          <ul className="flex flex-col gap-4">
            {data.received.map((s) => (
              <li
                key={s.id + s.child.id}
                {...target("slip-" + s.id + "-" + s.child.id)}
                className="space-y-3 rounded-xl border p-4 wrap-anywhere"
              >
                <h3 className="font-medium">
                  <bdi>{s.title}</bdi> · {personName(s.child)}
                </h3>
                <Details slip={s} />
                <p className="text-sm">
                  {s.answer
                    ? t("documents.savedAnswer", {
                        answer: t(s.answer.allow ? "documents.allow" : "documents.deny"),
                      })
                    : t("documents.status.pending")}
                </p>
                {s.closed ? (
                  <p className="text-sm text-muted-foreground">{t("documents.closed")}</p>
                ) : (
                  <Button
                    variant={s.answer ? "outline" : "default"}
                    onClick={() => setOpen({ kind: "answer", slip: s })}
                  >
                    {t(s.answer ? "documents.change" : "documents.answer")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </PageSection>
      )}
      {data && roles?.includes("teacher") && (
        <PageSection title={t("documents.sent")}>
          {!data.sent.length && (
            <p className="text-sm text-muted-foreground">
              {t(data.sections.length ? "documents.emptyTeacher" : "documents.noClasses")}
            </p>
          )}
          <ul className="flex flex-col gap-4">
            {data.sent.map((s) => (
              <li
                key={s.id}
                {...target("sent-" + s.id)}
                className="space-y-3 rounded-xl border p-4 wrap-anywhere"
              >
                <h3 className="font-medium">
                  <bdi>{s.title}</bdi> ·{" "}
                  {data.sections.find((section) => section.id === s.sectionId)?.name}
                </h3>
                <Details slip={s} />
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setOpen({ kind: "responses", id: s.id })}>
                    {t("documents.responses")}
                  </Button>
                  <Button variant="outline" onClick={() => setOpen({ kind: "edit", slip: s })}>
                    {t("documents.edit")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </PageSection>
      )}
      {data?.canSetRules && <Rules requireAll={data.requireAll} />}
      {data && (open?.kind === "new" || open?.kind === "edit") && (
        <TripEditor
          sections={data.sections}
          slip={open.kind === "edit" ? open.slip : undefined}
          close={close}
          today={me.data?.today ?? ""}
        />
      )}
      {open?.kind === "answer" && <Answer slip={open.slip} close={close} />}
      {responses && <Responses slip={responses} close={close} />}
    </Page>
  );
}

function Details({ slip }: { slip: TripDetails }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1 text-sm wrap-anywhere">
      <p dir="auto">{slip.place}</p>
      <p>
        {longDate(slip.date)} · {clockTime(slip.leavesAt)} – {clockTime(slip.returnsAt)}
      </p>
      {slip.note && (
        <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">
          {slip.note}
        </p>
      )}
      <p className="font-medium">{t("documents.deadline", { date: longDate(slip.answerBy) })}</p>
    </div>
  );
}

function Answer({ slip, close }: { slip: ReceivedSlip; close: () => void }) {
  const { t } = useTranslation();
  const answer = useAnswerSlip();
  const [allow, setAllow] = useState(slip.answer?.allow);
  const [signature, setSignature] = useState("");
  return (
    <Sheet open onOpenChange={(o) => !o && close()}>
      <SheetContent>
        <form
          className="flex h-full flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (answer.isPending || allow === undefined || !signature.trim()) return;
            answer.mutate(
              { id: slip.id, revision: slip.revision, childId: slip.child.id, allow, signature },
              {
                onSuccess: () => {
                  toast.add({ title: t("documents.saved") });
                  close();
                },
              },
            );
          }}
        >
          <SheetHeader>
            <SheetTitle className="wrap-anywhere">{slip.title}</SheetTitle>
            <SheetDescription>{personName(slip.child)}</SheetDescription>
          </SheetHeader>
          <FieldGroup className="flex-1 overflow-y-auto px-4">
            <Details slip={slip} />
            <FieldSet>
              <FieldLegend>
                {t("documents.permission", { child: personName(slip.child) })}
              </FieldLegend>
              {[true, false].map((value) => (
                <FieldLabel key={String(value)} className="min-h-10 cursor-pointer">
                  <input
                    type="radio"
                    name="permission"
                    required
                    checked={allow === value}
                    onChange={() => setAllow(value)}
                  />
                  {t(value ? "documents.allow" : "documents.deny")}
                </FieldLabel>
              ))}
            </FieldSet>
            <Field>
              <FieldLabel htmlFor="signature">{t("documents.signature")}</FieldLabel>
              <Input
                id="signature"
                maxLength={160}
                dir="auto"
                required
                pattern=".*\S.*"
                autoComplete="name"
                value={signature}
                onChange={(e) => setSignature(e.target.value)}
              />
            </Field>
            <p className="text-sm text-muted-foreground">{t("documents.health")}</p>
          </FieldGroup>
          <SheetFooter>
            {answer.isError && (
              <ErrorText>
                {t(
                  errorKind(answer.error) === "conflict" ? "documents.changed" : "documents.failed",
                )}
              </ErrorText>
            )}
            <Button type="submit" loading={answer.isPending}>
              {t("documents.submit")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function Responses({ slip, close }: { slip: SentSlip; close: () => void }) {
  const { t } = useTranslation();
  const remind = useRemind();
  return (
    <Sheet open onOpenChange={(o) => !o && close()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle className="wrap-anywhere">{slip.title}</SheetTitle>
          <SheetDescription>{t("documents.responses")}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto px-4">
          <dl className="grid grid-cols-2 gap-3">
            {(["allowed", "denied", "pending", "conflict"] as const).map((status) => (
              <div key={status}>
                <dt className="text-sm text-muted-foreground">{t(`documents.status.${status}`)}</dt>
                <dd className="text-xl font-semibold tabular-nums">
                  {
                    slip.students.filter(
                      (s) => (s.status === "ownChild" ? "conflict" : s.status) === status,
                    ).length
                  }
                </dd>
              </div>
            ))}
          </dl>
          <ul className="divide-y">
            {slip.students.map(({ student, status }) => (
              <li key={student.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                <span>{personName(student)}</span>
                <span className="font-medium">{t(`documents.status.${status}`)}</span>
              </li>
            ))}
          </ul>
        </div>
        {!slip.closed && (
          <SheetFooter>
            {remind.isError && (
              <ErrorText>
                {t(
                  errorKind(remind.error) === "conflict" ? "documents.changed" : "documents.failed",
                )}
              </ErrorText>
            )}
            {remind.data && <output>{t("documents.reminded", { count: remind.data.sent })}</output>}
            <Button
              loading={remind.isPending}
              onClick={() => remind.mutate({ id: slip.id, revision: slip.revision })}
            >
              {t("documents.remind")}
            </Button>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Rules({ requireAll }: { requireAll: boolean }) {
  const { t } = useTranslation();
  const save = useSetRules();
  return (
    <PageSection title={t("documents.rules")} description={t("documents.rulesHelp")}>
      <Field orientation="horizontal">
        <Checkbox
          id="require-all"
          checked={requireAll}
          disabled={save.isPending}
          onCheckedChange={(checked) =>
            save.mutate(
              { requireAll: checked },
              { onSuccess: () => toast.add({ title: t("documents.ruleSaved") }) },
            )
          }
        />
        <FieldLabel htmlFor="require-all">{t("documents.requireAll")}</FieldLabel>
      </Field>
      {save.isError && <ErrorText>{t("documents.failed")}</ErrorText>}
    </PageSection>
  );
}
