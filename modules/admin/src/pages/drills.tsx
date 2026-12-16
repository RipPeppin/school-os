import { useId, useRef, useState, type FormEvent } from "react";
import {
  errorKind,
  hasRole,
  holds,
  schoolYearStart,
  STARTER_DRILL_KINDS,
  type Drill,
  type DrillWithAttendance,
  type MyDrill,
  type PersonId,
  type StaffName,
} from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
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
import {
  useDrillFollowUp,
  useDrills,
  useMarkDrill,
  useMe,
  useMyDrills,
  useRecordDrill,
  useSetDrillSelfMark,
} from "../hooks.ts";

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

/**
 * The safety drills and staff training the school held (issue 485). Every staff member marks their own
 * attendance and follow-up action; the organiser records drills, marks anyone and reads who missed (541).
 */
export function DrillsPage() {
  const { t } = useTranslation();
  const me = useMe();
  const staff = hasRole(me.person, "admin") || hasRole(me.person, "teacher");
  const organiser = holds(me.person, "recordDrills");
  const mine = useMyDrills(staff);
  const data = useDrills(organiser);

  // The organiser comes to record a drill first; their own attendance follows the form.
  const own = (
    <>
      {mine.isLoadingError && <QueryError kind={errorKind(mine.error)} onRetry={mine.refetch} />}
      {mine.data && (
        <MyDrills drills={mine.data.drills} selfMark={mine.data.selfMark} me={me.person.id} />
      )}
    </>
  );

  if (!staff)
    return (
      <Page width="narrow">
        <PageHeader title={t("drills.title")} />
        <p className="text-muted-foreground">{t("drills.notAllowed")}</p>
      </Page>
    );

  return (
    <Page width="narrow">
      <PageHeader
        title={t("drills.title")}
        description={t(organiser ? "drills.description" : "drills.staffDescription")}
      />
      {!data.data && own}
      {data.isLoadingError && <QueryError kind={errorKind(data.error)} onRetry={data.refetch} />}
      {data.data && (
        <>
          <RecordForm kinds={data.data.kinds} today={me.today} />
          {own}
          <YearSummary drills={data.data.drills} today={me.today} />
          <DrillLog drills={data.data.drills} staff={data.data.staff} />
          <SelfMarkSetting allowed={data.data.selfMark} />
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

function DrillLog({ drills, staff }: { drills: DrillWithAttendance[]; staff: StaffName[] }) {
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
              <Attendance drill={d} staff={staff} />
            </li>
          ))}
        </ul>
      )}
    </PageSection>
  );
}

/** This school year's drills for the viewer: mark themselves present and add their follow-up (issue 541). */
function MyDrills({
  drills,
  selfMark,
  me,
}: {
  drills: MyDrill[];
  selfMark: boolean;
  me: PersonId;
}) {
  const { t } = useTranslation();
  const { date, time } = useFormat();
  const kindName = useKindName();
  return (
    <PageSection
      title={t("drills.mine.title")}
      description={t(selfMark ? "drills.mine.selfMark" : "drills.mine.organiserMarks")}
    >
      {drills.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("drills.mine.none")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {drills.map((d) => (
            <li key={d.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <div>
                <p className="font-medium" dir="auto">
                  {kindName(d.kind)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("drills.mine.when", {
                    date: date(d.heldOn),
                    time: time(`${d.heldOn}T${d.startsAt}`),
                  })}
                </p>
              </div>
              <MyAttendance drill={d} selfMark={selfMark} me={me} />
            </li>
          ))}
        </ul>
      )}
    </PageSection>
  );
}

function MyAttendance({
  drill,
  selfMark,
  me,
}: {
  drill: MyDrill;
  selfMark: boolean;
  me: PersonId;
}) {
  const { t } = useTranslation();
  const mark = useMarkDrill();
  const setPresent = (present: boolean) =>
    mark.mutate(
      { drillId: drill.id, personId: me, present },
      { onError: () => toast.error(t("drills.mine.markFailed")) },
    );
  if (!drill.present)
    return selfMark ? (
      <div>
        <Button size="lg" disabled={mark.isPending} onClick={() => setPresent(true)}>
          {t("drills.mine.iWasThere")}
        </Button>
      </div>
    ) : (
      <p className="text-sm text-muted-foreground">{t("drills.mine.notMarked")}</p>
    );
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{t("drills.mine.present")}</span>
        {selfMark && (
          <Button
            variant="link"
            size="sm"
            disabled={mark.isPending}
            onClick={() => setPresent(false)}
          >
            {t("drills.mine.unmark")}
          </Button>
        )}
      </div>
      <FollowUpForm drill={drill} key={drill.followUp} />
    </>
  );
}

/** The staff member's one follow-up action for this training; saving again replaces it. */
function FollowUpForm({ drill }: { drill: MyDrill }) {
  const { t } = useTranslation();
  const ids = useId();
  const save = useDrillFollowUp();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (save.isPending) return;
    const value = new FormData(e.currentTarget).get("followUp");
    save.mutate(
      { drillId: drill.id, followUp: typeof value === "string" ? value : "" },
      { onSuccess: () => toast.success(t("drills.mine.followUpSaved")) },
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <Field>
        <FieldLabel htmlFor={`${ids}-followUp`}>{t("drills.mine.followUp")}</FieldLabel>
        <Textarea
          id={`${ids}-followUp`}
          name="followUp"
          dir="auto"
          maxLength={500}
          rows={2}
          defaultValue={drill.followUp}
        />
      </Field>
      {save.isError && <ErrorText>{t("drills.mine.followUpFailed")}</ErrorText>}
      <div>
        <Button type="submit" variant="outline" disabled={save.isPending}>
          {t("drills.mine.saveFollowUp")}
        </Button>
      </div>
    </form>
  );
}

/** The organiser's register for one drill: who was there, their follow-ups, and who missed (issue 541). */
function Attendance({ drill, staff }: { drill: DrillWithAttendance; staff: StaffName[] }) {
  const { t } = useTranslation();
  const { personName } = useFormat();
  const mark = useMarkDrill();
  const byPerson = new Map(drill.attendance.map((a) => [a.personId, a]));
  const missed = staff.filter((s) => !byPerson.has(s.id));
  // Counted from current staff, like the names below: someone who has left isn't in either.
  const present = staff.length - missed.length;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer py-1 font-medium">
        {t("drills.attendance.summary", {
          present,
          missed: missed.length,
        })}
      </summary>
      <div className="flex flex-col gap-3 pt-2">
        <div>
          <p className="font-medium">{t("drills.attendance.missed")}</p>
          {missed.length === 0 ? (
            <p className="text-muted-foreground">{t("drills.attendance.noneMissed")}</p>
          ) : (
            <ul className="list-disc ps-5">
              {missed.map((s) => (
                <li key={s.id}>
                  <bdi>{personName(s)}</bdi>
                </li>
              ))}
            </ul>
          )}
        </div>
        <fieldset className="flex flex-col gap-2" disabled={mark.isPending}>
          <legend className="mb-1 font-medium">{t("drills.attendance.register")}</legend>
          {staff.map((s) => {
            const here = byPerson.get(s.id);
            return (
              <div key={s.id} className="flex flex-col gap-0.5">
                <label className="flex min-h-8 items-center gap-2">
                  <Checkbox
                    checked={!!here}
                    onCheckedChange={(on) =>
                      mark.mutate(
                        { drillId: drill.id, personId: s.id, present: on },
                        { onError: () => toast.error(t("drills.mine.markFailed")) },
                      )
                    }
                  />
                  <bdi>{personName(s)}</bdi>
                </label>
                {here?.followUp && (
                  <p
                    dir="auto"
                    className="ps-6 break-words whitespace-pre-wrap text-muted-foreground"
                  >
                    {t("drills.attendance.followUp")} {here.followUp}
                  </p>
                )}
              </div>
            );
          })}
        </fieldset>
      </div>
    </details>
  );
}

/** The school's choice whether staff may mark themselves present (issue 541; default yes). */
function SelfMarkSetting({ allowed }: { allowed: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const save = useSetDrillSelfMark();
  return (
    <PageSection title={t("drills.setting.title")}>
      <div className="flex items-start gap-2 text-sm">
        <Checkbox
          id={id}
          aria-describedby={`${id}-help`}
          checked={allowed}
          disabled={save.isPending}
          onCheckedChange={(on) =>
            save.mutate({ allowed: on }, { onError: () => toast.error(t("drills.setting.failed")) })
          }
        />
        <div>
          <label htmlFor={id} className="font-medium">
            {t("drills.setting.selfMark")}
          </label>
          <p id={`${id}-help`} className="text-muted-foreground">
            {t("drills.setting.help")}
          </p>
        </div>
      </div>
    </PageSection>
  );
}
