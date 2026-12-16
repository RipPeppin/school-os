import { useId, useRef, useState, type FormEvent } from "react";
import {
  errorKind,
  holds,
  schoolYearStart,
  STARTER_DRILL_KINDS,
  type Drill,
} from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";

import { useFormat } from "../format.ts";
import { useDrills, useMe, useRecordDrill } from "../hooks.ts";

/** The choice that opens a box for a new kind. Kinds are trimmed, so none starts with a space. */
const NEW_KIND = " new";

/** A starter kind in the viewer's language; a kind the school added, as it was typed. */
function useKindName() {
  const { t } = useTranslation();
  return (kind: string) => {
    const starter = STARTER_DRILL_KINDS.find((k) => k === kind);
    return starter ? t(`drills.kind.${starter}`) : kind;
  };
}

/** The safety drills and staff training the school held, and a form to record one (issue 485). */
export function DrillsPage() {
  const { t } = useTranslation();
  const me = useMe();
  const allowed = holds(me.person, "recordDrills");
  const data = useDrills(allowed);

  if (!allowed)
    return (
      <Page width="narrow">
        <PageHeader title={t("drills.title")} />
        <p className="text-muted-foreground">{t("drills.notAllowed")}</p>
      </Page>
    );

  return (
    <Page width="narrow">
      <PageHeader title={t("drills.title")} description={t("drills.description")} />
      {data.isLoadingError && <QueryError kind={errorKind(data.error)} onRetry={data.refetch} />}
      {data.data && (
        <>
          <RecordForm kinds={data.data.kinds} today={me.today} />
          <YearSummary drills={data.data.drills} today={me.today} />
          <DrillLog drills={data.data.drills} />
        </>
      )}
    </Page>
  );
}

function RecordForm({ kinds, today }: { kinds: string[]; today: string }) {
  const { t } = useTranslation();
  const ids = useId();
  const kindName = useKindName();
  const record = useRecordDrill();
  // isPending lags a render, so a double-click would save the drill twice; this flag doesn't.
  const sending = useRef(false);
  const [kind, setKind] = useState(kinds[0] ?? NEW_KIND);
  const items = [
    ...kinds.map((k) => ({ value: k, label: kindName(k) })),
    { value: NEW_KIND, label: t("drills.form.newKind") },
  ];

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    const target = e.currentTarget;
    const form = new FormData(target);
    const get = (key: string) => {
      const v = form.get(key);
      return typeof v === "string" ? v : "";
    };
    record.mutate(
      {
        kind: kind === NEW_KIND ? get("newKind") : kind,
        heldOn: get("heldOn"),
        startsAt: get("startsAt"),
        ledBy: get("ledBy"),
        minutes: Number(get("minutes")),
        notes: get("notes"),
      },
      {
        onSuccess: (saved) => {
          toast.success(t("drills.form.saved", { kind: kindName(saved.kind) }));
          target.reset();
          setKind(saved.kind);
        },
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  }

  return (
    <PageSection title={t("drills.form.title")}>
      <form onSubmit={submit} className="rounded-xl border bg-card p-4">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={`${ids}-kind`}>{t("drills.form.kind")}</FieldLabel>
            <Select items={items} value={kind} onValueChange={(v) => setKind(v ?? kind)}>
              <SelectTrigger id={`${ids}-kind`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {items.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {kind === NEW_KIND && (
            <Field>
              <FieldLabel htmlFor={`${ids}-newKind`}>{t("drills.form.newKindName")}</FieldLabel>
              <Input id={`${ids}-newKind`} name="newKind" dir="auto" required maxLength={60} />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${ids}-heldOn`}>{t("drills.form.date")}</FieldLabel>
              <Input
                id={`${ids}-heldOn`}
                name="heldOn"
                type="date"
                required
                max={today}
                defaultValue={today}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${ids}-startsAt`}>{t("drills.form.time")}</FieldLabel>
              <Input id={`${ids}-startsAt`} name="startsAt" type="time" required />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${ids}-ledBy`}>{t("drills.form.ledBy")}</FieldLabel>
              <Input id={`${ids}-ledBy`} name="ledBy" dir="auto" required maxLength={120} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${ids}-minutes`}>{t("drills.form.minutes")}</FieldLabel>
              <Input
                id={`${ids}-minutes`}
                name="minutes"
                type="number"
                inputMode="numeric"
                required
                min={1}
                max={600}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${ids}-notes`}>{t("drills.form.notes")}</FieldLabel>
            <Textarea id={`${ids}-notes`} name="notes" dir="auto" maxLength={2000} />
          </Field>
          {record.isError && <ErrorText>{t("drills.form.failed")}</ErrorText>}
          <div>
            <Button type="submit" disabled={record.isPending}>
              {record.isPending ? t("drills.form.saving") : t("drills.form.save")}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </PageSection>
  );
}

/** How many of each kind the school held this school year, for the principal and state reports. */
function YearSummary({ drills, today }: { drills: Drill[]; today: string }) {
  const { t } = useTranslation();
  const kindName = useKindName();
  const start = schoolYearStart(today);
  const counts = new Map<string, number>();
  for (const d of drills) if (d.heldOn >= start) counts.set(d.kind, (counts.get(d.kind) ?? 0) + 1);
  return (
    <PageSection title={t("drills.year.title")}>
      {counts.size === 0 ? (
        <p className="text-sm text-muted-foreground">{t("drills.year.none")}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {[...counts].map(([kind, count]) => (
            <li key={kind} className="flex justify-between gap-4 text-sm">
              <span dir="auto">{kindName(kind)}</span>
              <span className="tabular-nums">{t("drills.year.held", { count })}</span>
            </li>
          ))}
        </ul>
      )}
    </PageSection>
  );
}

function DrillLog({ drills }: { drills: Drill[] }) {
  const { t } = useTranslation();
  const { date, time } = useFormat();
  const kindName = useKindName();
  return (
    <PageSection title={t("drills.log.title")}>
      {drills.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("drills.log.none")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {drills.map((d) => (
            <li key={d.id} className="flex flex-col gap-1 rounded-xl border bg-card p-4">
              <p className="font-medium" dir="auto">
                {kindName(d.kind)}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("drills.log.when", {
                  date: date(d.heldOn),
                  time: time(`${d.heldOn}T${d.startsAt}`),
                  count: d.minutes,
                })}
              </p>
              <p className="text-sm">
                {t("drills.log.ledBy")} <bdi>{d.ledBy}</bdi>
              </p>
              {d.notes && (
                <p dir="auto" className="text-sm break-words whitespace-pre-wrap">
                  {d.notes}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </PageSection>
  );
}
