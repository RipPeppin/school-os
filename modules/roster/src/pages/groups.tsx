import { useSourceTarget } from "@school-os/ui/lib/source-target";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_GROUP_KINDS,
  errorKind,
  hasRole,
  holds,
  mayManageGroups,
  runsGroup,
  type GroupKind,
  type GroupPerson,
  type GroupSchedule,
  type PersonId,
  type StudentGroup,
} from "@school-os/contract";
import { Alert, AlertDescription } from "@school-os/ui/components/alert";
import { Badge } from "@school-os/ui/components/badge";
import { Button, buttonVariants } from "@school-os/ui/components/button";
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
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { toast } from "@school-os/ui/components/toast";
import { clock, gradeName, personName } from "@school-os/ui/lib/format";

import {
  useAllowGroupAttendance,
  useDeleteGroup,
  useGroups,
  useMe,
  useSaveGroup,
  useSaveGroupKinds,
  useSetGroupAttendance,
} from "../hooks.ts";

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
// 2024-01-01 was a Monday, so day n of the week is January n.
const dayName = (day: number, lang: string) =>
  new Intl.DateTimeFormat(lang, { weekday: "short" }).format(new Date(2024, 0, day));
const toMinutes = (value: string) => {
  const [h = "", m = ""] = value.split(":");
  return Number(h) * 60 + Number(m);
};
const toTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** A kind's name; a starting kind the school hasn't renamed shows in the reader's language. */
type KindKey = "groups.unknownKind" | `groups.kinds.${(typeof DEFAULT_GROUP_KINDS)[number]["id"]}`;
// Only the keys used here: the full typed t is too deep for tsc to compare.
const kindNameIn = (t: (key: KindKey) => string) => (kind: GroupKind | undefined) => {
  if (!kind) return t("groups.unknownKind");
  const starter = DEFAULT_GROUP_KINDS.find((k) => k.id === kind.id && k.name === kind.name);
  return starter ? t(`groups.kinds.${starter.id}`) : kind.name;
};

function useKindName() {
  return kindNameIn(useTranslation().t);
}

/**
 * Groups that aren't classes (issue 483): who is in each, who runs it and when it meets. Each
 * person sees what the server lets them; whoever manages groups makes and changes them.
 */
export function GroupsPage() {
  const target = useSourceTarget();
  const { t, i18n } = useTranslation();
  const me = useMe();
  const groups = useGroups();
  const kindName = useKindName();
  const [editing, setEditing] = useState<StudentGroup | "new" | null>(null);
  const [editingKinds, setEditingKinds] = useState(false);
  const manages = mayManageGroups(me.person);
  const allow = useAllowGroupAttendance();
  const setAttendance = useSetGroupAttendance();
  const failed = () => toast.add({ title: t("groups.saveFailed"), type: "error" });

  const data = groups.data;
  const byId = new Map(data?.people.map((p) => [p.id, p]));
  const names = (ids: PersonId[]) =>
    ids
      .flatMap((id) => {
        const p = byId.get(id);
        return p ? [personName(p)] : [];
      })
      .toSorted((a, b) => a.localeCompare(b, i18n.language));
  const list = (items: string[]) =>
    new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(items);
  const when = (s: GroupSchedule | null) =>
    s
      ? [
          list(s.days.map((d) => dayName(d, i18n.language))),
          `${clock(s.startsAt)}–${clock(s.endsAt)}`,
          s.room,
        ]
          .filter(Boolean)
          .join(" · ")
      : t("groups.noSchedule");

  return (
    <Page>
      <PageHeader
        title={t("groups.title")}
        description={t("groups.description")}
        actions={
          manages &&
          data && (
            <>
              <Button variant="outline" onClick={() => setEditingKinds(true)}>
                {t("groups.kindsTitle")}
              </Button>
              <Button onClick={() => setEditing("new")}>{t("groups.new")}</Button>
            </>
          )
        }
      />
      {manages && data && (
        <div className="flex max-w-2xl items-start gap-3 rounded-xl border bg-card p-4">
          <input
            id="allow-group-attendance"
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-primary"
            aria-describedby="allow-group-attendance-help"
            checked={data.attendance}
            disabled={allow.isPending}
            onChange={(e) => allow.mutate({ allowed: e.target.checked }, { onError: failed })}
          />
          <div>
            <label htmlFor="allow-group-attendance" className="font-medium">
              {t("groups.allowAttendance")}
            </label>
            <p id="allow-group-attendance-help" className="text-sm text-muted-foreground">
              {t("groups.allowAttendanceHelp")}
            </p>
          </div>
        </div>
      )}
      {!data ? (
        groups.isError ? (
          <QueryError kind={errorKind(groups.error)} onRetry={groups.refetch} />
        ) : (
          <ListSkeleton rows={3} />
        )
      ) : data.groups.length === 0 ? (
        <p className="rounded-xl border border-dashed p-4 text-muted-foreground">
          {t(
            manages
              ? "groups.emptyManager"
              : hasRole(me.person, "teacher") || holds(me.person, "viewStudents")
                ? "groups.empty"
                : "groups.emptyFamily",
          )}
        </p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {data.groups.map((group) => {
            const kind = data.kinds.find((k) => k.id === group.kindId);
            const students = names(group.studentIds);
            return (
              <li
                key={group.id}
                {...target("group-" + group.id)}
                className="flex flex-col gap-3 rounded-xl border bg-card p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <h2 className="font-heading text-lg font-semibold">
                      <bdi>{group.name}</bdi>
                    </h2>
                    <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      <Badge variant="secondary">{kindName(kind)}</Badge>
                      {kind?.private !== false && <span>{t("groups.private")}</span>}
                    </p>
                  </div>
                  {manages && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t("groups.editNamed", { name: group.name })}
                      onClick={() => setEditing(group)}
                    >
                      {t("groups.edit")}
                    </Button>
                  )}
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                  <dt className="text-muted-foreground">{t("groups.when")}</dt>
                  <dd>{when(group.schedule)}</dd>
                  <dt className="text-muted-foreground">{t("groups.runBy")}</dt>
                  <dd>
                    <bdi>{list(names([...new Set([group.ownerId, ...group.staffIds])]))}</bdi>
                  </dd>
                  <dt className="text-muted-foreground">
                    {t("groups.students", { count: students.length })}
                  </dt>
                  <dd>{students.length ? <bdi>{list(students)}</bdi> : t("groups.noStudents")}</dd>
                </dl>
                {data.attendance && (group.ownerId === me.person.id || manages) && (
                  <label className="flex min-h-6 items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      aria-label={t("groups.takesAttendanceNamed", { name: group.name })}
                      checked={group.takesAttendance}
                      disabled={setAttendance.isPending}
                      onChange={(e) =>
                        setAttendance.mutate(
                          { id: group.id, on: e.target.checked },
                          { onError: failed },
                        )
                      }
                    />
                    {t("groups.takesAttendance")}
                  </label>
                )}
                {data.attendance &&
                  group.takesAttendance &&
                  (runsGroup(me.person.id, group) || data.officeMarks.includes(group.id)) && (
                    <Link
                      to="/groups/$groupId/attendance"
                      params={{ groupId: group.id }}
                      aria-label={t("groups.takeAttendanceNamed", { name: group.name })}
                      className={buttonVariants({ variant: "outline", className: "self-start" })}
                    >
                      {t("groups.takeAttendance")}
                    </Link>
                  )}
              </li>
            );
          })}
        </ul>
      )}
      {editing && data && (
        <GroupDialog
          group={editing === "new" ? undefined : editing}
          kinds={data.kinds}
          people={data.people}
          onClose={() => setEditing(null)}
        />
      )}
      {editingKinds && data && (
        <KindsDialog
          kinds={data.kinds}
          groups={data.groups}
          onClose={() => setEditingKinds(false)}
        />
      )}
    </Page>
  );
}

function PeoplePicker({
  legend,
  people,
  chosen,
  onChange,
}: {
  legend: string;
  people: GroupPerson[];
  chosen: PersonId[];
  onChange: (chosen: PersonId[]) => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState("");
  const filterId = useId();
  const wanted = filter.trim().toLowerCase();
  const shown = people.filter(
    (p) =>
      chosen.includes(p.id) ||
      !wanted ||
      `${p.givenName} ${p.familyName} ${p.arabicName ?? ""}`.toLowerCase().includes(wanted),
  );
  return (
    <FieldSet>
      <FieldLegend variant="label">
        {legend} ({t("groups.chosen", { count: chosen.length })})
      </FieldLegend>
      <label htmlFor={filterId} className="sr-only">
        {t("groups.find", { what: legend })}
      </label>
      <Input
        id={filterId}
        type="search"
        dir="auto"
        placeholder={t("groups.find", { what: legend })}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <div className="grid max-h-56 gap-2 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
        {shown.map((p) => {
          const label = personName(p);
          const detail = p.gradeLevel !== undefined ? gradeName(p.gradeLevel) : p.title;
          return (
            <label key={p.id} className="flex min-h-6 items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-primary"
                checked={chosen.includes(p.id)}
                onChange={(e) =>
                  onChange(e.target.checked ? [...chosen, p.id] : chosen.filter((c) => c !== p.id))
                }
              />
              <span>
                <bdi>{label}</bdi>
                {detail && <span className="block text-muted-foreground">{detail}</span>}
              </span>
            </label>
          );
        })}
        {shown.length === 0 && <p className="text-muted-foreground">{t("groups.nobody")}</p>}
      </div>
    </FieldSet>
  );
}

function GroupDialog({
  group,
  kinds,
  people,
  onClose,
}: {
  group: StudentGroup | undefined;
  kinds: GroupKind[];
  people: GroupPerson[];
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const kindName = useKindName();
  const save = useSaveGroup();
  const remove = useDeleteGroup();
  const kindGroup = useId();
  const students = people.filter((p) => hasRole(p, "student"));
  const staff = people.filter((p) => !hasRole(p, "student"));
  const [name, setName] = useState(group?.name ?? "");
  const [kindId, setKindId] = useState(group?.kindId ?? kinds[0]?.id ?? "");
  const [ownerId, setOwnerId] = useState<PersonId>(group?.ownerId ?? me.person.id);
  const [staffIds, setStaffIds] = useState(group?.staffIds ?? []);
  const [studentIds, setStudentIds] = useState(group?.studentIds ?? []);
  const [scheduled, setScheduled] = useState(!!group?.schedule);
  const [days, setDays] = useState<number[]>(group?.schedule?.days ?? []);
  const [startsAt, setStartsAt] = useState(toTime(group?.schedule?.startsAt ?? 15 * 60));
  const [endsAt, setEndsAt] = useState(toTime(group?.schedule?.endsAt ?? 16 * 60));
  const [room, setRoom] = useState(group?.schedule?.room ?? "");
  const [startsOn, setStartsOn] = useState(group?.schedule?.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(group?.schedule?.endsOn ?? "");
  const [nameError, setNameError] = useState<string>();
  const [problem, setProblem] = useState<string>();

  const submit = () => {
    const wanted = name.trim();
    if (!wanted) {
      setNameError(t("groups.nameNeeded"));
      document.getElementById("group-name")?.focus();
      return;
    }
    let schedule: GroupSchedule | null = null;
    if (scheduled) {
      if (days.length === 0) {
        setProblem(t("groups.pickDay"));
        return;
      }
      if (toMinutes(endsAt) <= toMinutes(startsAt)) {
        setProblem(t("groups.endAfterStart"));
        return;
      }
      if (startsOn && endsOn && endsOn < startsOn) {
        setProblem(t("groups.lastAfterFirst"));
        return;
      }
      schedule = {
        days: days.toSorted((a, b) => a - b),
        startsAt: toMinutes(startsAt),
        endsAt: toMinutes(endsAt),
        ...(room.trim() && { room: room.trim() }),
        ...(startsOn && { startsOn }),
        ...(endsOn && { endsOn }),
      };
    }
    save.mutate(
      {
        ...(group && { id: group.id }),
        name: wanted,
        kindId,
        ownerId,
        staffIds,
        studentIds,
        schedule,
      },
      {
        onSuccess: () => {
          toast.add({ title: t("groups.saved", { name: wanted }), type: "success" });
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {group ? t("groups.editNamed", { name: group.name }) : t("groups.new")}
            </DialogTitle>
            <DialogDescription>{t("groups.dialogHelp")}</DialogDescription>
          </DialogHeader>
          <Field data-invalid={!!nameError || undefined}>
            <FieldLabel htmlFor="group-name">{t("groups.name")}</FieldLabel>
            <Input
              id="group-name"
              dir="auto"
              maxLength={80}
              value={name}
              aria-invalid={!!nameError || undefined}
              aria-describedby={nameError ? "group-name-error" : undefined}
              onChange={(e) => {
                setName(e.target.value);
                setNameError(undefined);
              }}
            />
            <FieldError id="group-name-error">{nameError}</FieldError>
          </Field>
          <FieldSet>
            <FieldLegend variant="label">{t("groups.kind")}</FieldLegend>
            {kinds.map((k) => (
              <label key={k.id} className="flex min-h-6 items-start gap-3">
                <input
                  type="radio"
                  name={kindGroup}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                  checked={kindId === k.id}
                  onChange={() => setKindId(k.id)}
                />
                <span>
                  {kindName(k)}
                  {k.private && (
                    <span className="block text-muted-foreground">{t("groups.privateHelp")}</span>
                  )}
                </span>
              </label>
            ))}
          </FieldSet>
          <Field>
            <FieldLabel htmlFor="group-owner">{t("groups.owner")}</FieldLabel>
            <select
              id="group-owner"
              className="h-9 w-full rounded-md border bg-background px-3"
              value={ownerId}
              onChange={(e) => {
                const found = staff.find((p) => p.id === e.target.value);
                if (found) setOwnerId(found.id);
              }}
            >
              {staff
                .toSorted((a, b) => personName(a).localeCompare(personName(b), i18n.language))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {personName(p)}
                  </option>
                ))}
            </select>
          </Field>
          <PeoplePicker
            legend={t("groups.staff")}
            people={staff}
            chosen={staffIds}
            onChange={setStaffIds}
          />
          <PeoplePicker
            legend={t("groups.studentsLegend")}
            people={students}
            chosen={studentIds}
            onChange={setStudentIds}
          />
          <label className="flex min-h-6 items-center gap-3">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={scheduled}
              onChange={(e) => {
                setScheduled(e.target.checked);
                setProblem(undefined);
              }}
            />
            {t("groups.meetsAtSetTimes")}
          </label>
          {scheduled && (
            <div className="flex flex-col gap-4 border-s ps-4 ms-2">
              <FieldSet>
                <FieldLegend variant="label">{t("groups.days")}</FieldLegend>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {DAYS.map((d) => (
                    <label key={d} className="flex min-h-6 items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={days.includes(d)}
                        onChange={(e) => {
                          setDays(e.target.checked ? [...days, d] : days.filter((x) => x !== d));
                          setProblem(undefined);
                        }}
                      />
                      {dayName(d, i18n.language)}
                    </label>
                  ))}
                </div>
              </FieldSet>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="group-starts">{t("groups.startsAt")}</FieldLabel>
                  <Input
                    id="group-starts"
                    type="time"
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="group-ends">{t("groups.endsAt")}</FieldLabel>
                  <Input
                    id="group-ends"
                    type="time"
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="group-first">{t("groups.startsOn")}</FieldLabel>
                  <Input
                    id="group-first"
                    type="date"
                    value={startsOn}
                    onChange={(e) => setStartsOn(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="group-last">{t("groups.endsOn")}</FieldLabel>
                  <Input
                    id="group-last"
                    type="date"
                    value={endsOn}
                    onChange={(e) => setEndsOn(e.target.value)}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="group-room">{t("groups.room")}</FieldLabel>
                <Input
                  id="group-room"
                  dir="auto"
                  maxLength={60}
                  value={room}
                  onChange={(e) => setRoom(e.target.value)}
                />
              </Field>
            </div>
          )}
          {problem && <ErrorText>{problem}</ErrorText>}
          {(save.isError || remove.isError) && <ErrorText>{t("groups.saveFailed")}</ErrorText>}
          <DialogFooter>
            {group && (
              <Button
                type="button"
                variant="destructive"
                className="sm:me-auto"
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutate(
                    { id: group.id },
                    {
                      onSuccess: () => {
                        toast.add({ title: t("groups.deleted", { name: group.name }) });
                        onClose();
                      },
                    },
                  )
                }
              >
                {t("groups.delete")}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              {t("groups.cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {t("groups.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The kinds as typed, trimmed, with a starting kind left unchanged keeping its stored name, so
 * saving in Arabic doesn't rename "Support" to "دعم" for everyone. Names must differ as stored and
 * as shown in every language (`shownIn`): a new "دعم" beside Support reads as two "دعم" in Arabic.
 */
export function kindsToSave(
  rows: GroupKind[],
  before: GroupKind[],
  shown: (kind: GroupKind) => string,
  shownIn: ((kind: GroupKind) => string)[],
): { kind: "ok"; kinds: GroupKind[] } | { kind: "noName" | "sameName" } {
  const kinds = rows.map((r) => {
    const was = before.find((k) => k.id === r.id);
    const name = r.name.trim();
    return { ...r, name: was && name === shown(was) ? was.name : name };
  });
  const clash = (names: string[]) =>
    new Set(names.map((n) => n.trim().toLowerCase())).size !== names.length;
  if (kinds.some((k) => !k.name)) return { kind: "noName" };
  if ([(k: GroupKind) => k.name, ...shownIn].some((name) => clash(kinds.map(name))))
    return { kind: "sameName" };
  return { kind: "ok", kinds };
}

/**
 * Rename, add and remove the school's group kinds, and mark one private (issue 512). A kind groups
 * still use can't be removed, and making a private kind open warns first, since it shows that
 * kind's members to more staff (docs/privacy.md).
 */
function KindsDialog({
  kinds,
  groups,
  onClose,
}: {
  kinds: GroupKind[];
  groups: StudentGroup[];
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const kindName = useKindName();
  const save = useSaveGroupKinds();
  const shownIn = Object.keys(i18n.options.resources ?? {}).map((lng) =>
    kindNameIn(i18n.getFixedT(lng)),
  );
  const ids = useId();
  // A starting kind shows in the reader's language; saved unchanged, it keeps its stored name.
  const [rows, setRows] = useState(kinds.map((k) => ({ ...k, name: kindName(k) })));
  const [problem, setProblem] = useState<string>();
  const update = (id: string, change: Partial<GroupKind>) => {
    setRows(rows.map((r) => (r.id === id ? { ...r, ...change } : r)));
    setProblem(undefined);
  };

  const submit = () => {
    const out = kindsToSave(rows, kinds, kindName, shownIn);
    if (out.kind !== "ok") {
      setProblem(t(out.kind === "noName" ? "groups.kindNameNeeded" : "groups.kindNameTaken"));
      return;
    }
    save.mutate(
      { kinds: out.kinds },
      {
        onSuccess: () => {
          toast.add({ title: t("groups.kindsSaved"), type: "success" });
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("groups.kindsTitle")}</DialogTitle>
            <DialogDescription>{t("groups.kindsHelp")}</DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-4">
            {rows.map((row, i) => {
              const inUse = groups.some((g) => g.kindId === row.id);
              const wasPrivate = kinds.find((k) => k.id === row.id)?.private === true;
              return (
                <li key={row.id} className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <Input
                      className="min-w-40 flex-1"
                      dir="auto"
                      maxLength={60}
                      aria-label={t("groups.kindNameLabel", { n: i + 1 })}
                      value={row.name}
                      onChange={(e) => update(row.id, { name: e.target.value })}
                    />
                    <label className="flex min-h-6 items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        aria-label={t("groups.kindPrivateNamed", { name: row.name || i + 1 })}
                        checked={row.private}
                        onChange={(e) => update(row.id, { private: e.target.checked })}
                      />
                      {t("groups.kindPrivate")}
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={inUse || rows.length === 1}
                      aria-label={t("groups.removeKind", { name: row.name || i + 1 })}
                      aria-describedby={inUse ? `${ids}-${row.id}-used` : undefined}
                      onClick={() => setRows(rows.filter((r) => r.id !== row.id))}
                    >
                      {t("groups.remove")}
                    </Button>
                  </div>
                  {inUse && (
                    <p id={`${ids}-${row.id}-used`} className="text-sm text-muted-foreground">
                      {t("groups.kindInUse")}
                    </p>
                  )}
                  {wasPrivate && !row.private && (
                    <Alert>
                      <AlertDescription>{t("groups.openWarning")}</AlertDescription>
                    </Alert>
                  )}
                </li>
              );
            })}
          </ul>
          {rows.length < 20 && (
            <Button
              type="button"
              variant="outline"
              className="self-start"
              onClick={() =>
                // A new kind starts private, the safer choice. No crypto.randomUUID: it needs HTTPS.
                setRows([
                  ...rows,
                  { id: `kind-${Date.now().toString(36)}-${rows.length}`, name: "", private: true },
                ])
              }
            >
              {t("groups.addKind")}
            </Button>
          )}
          {problem && <ErrorText>{problem}</ErrorText>}
          {save.isError && <ErrorText>{t("groups.saveFailed")}</ErrorText>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("groups.cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {t("groups.saveKinds")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
