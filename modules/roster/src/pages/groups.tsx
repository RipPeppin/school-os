import { Link, useNavigate, useBlocker } from "@tanstack/react-router";
import { ArrowLeftIcon, ChevronRightIcon, LockIcon } from "lucide-react";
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
  type ListedGroup,
  type PersonId,
  type StudentGroup,
} from "@school-os/contract";
import { Alert, AlertDescription } from "@school-os/ui/components/alert";
import { cn } from "@school-os/ui/lib/utils";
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
import { Reopenable, SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";
import { toast } from "@school-os/ui/components/toast";
import { clock, gradeName, longDate, personName } from "@school-os/ui/lib/format";
import { statusIcon } from "@school-os/ui/lib/icons";

import {
  useAllowGroupAttendance,
  useDeleteGroup,
  useLoadGroups,
  useGroup,
  useGroupRecipients,
  useGroupRegisterToday,
  useGroups,
  useMe,
  useSaveGroup,
  useSaveGroupKinds,
  useSetGroupAttendance,
} from "../hooks.ts";

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
// 2024-01-01 was a Monday, so day n of the week is January n.
const dayName = (day: number, lang: string, weekday: "short" | "long" = "short") =>
  new Intl.DateTimeFormat(lang, { weekday }).format(new Date(2024, 0, day));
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

/** "Today, 3:30 PM to 4:30 PM · Gym": when a group meets next, or why it has nothing to show. */
function useWhen(today: string) {
  const { t, i18n } = useTranslation();
  const day = (date: string) => {
    const away = (Date.parse(date) - Date.parse(today)) / 86_400_000;
    if (away === 0) return t("groups.today");
    if (away === 1) return t("groups.tomorrow");
    // Past a week a weekday alone would read as this week's.
    return new Intl.DateTimeFormat(i18n.language, {
      weekday: "long",
      ...(away >= 7 && { month: "long", day: "numeric" }),
      timeZone: "UTC",
    }).format(new Date(`${date}T00:00:00Z`));
  };
  const hours = (s: GroupSchedule) =>
    t("groups.hours", { from: clock(s.startsAt), to: clock(s.endsAt) });
  return {
    day,
    hours,
    none: (s: GroupSchedule | null) => t(s ? "groups.noMore" : "groups.noSchedule"),
    line: (g: ListedGroup) =>
      g.next && g.schedule
        ? [`${day(g.next)}${t("groups.comma")}${hours(g.schedule)}`, g.schedule.room]
            .filter(Boolean)
            .join(" · ")
        : t(g.schedule ? "groups.noMore" : "groups.noSchedule"),
  };
}

/** Soonest next meeting first; groups with none last, by name. */
const bySoonest = (lang: string) => (a: ListedGroup, b: ListedGroup) =>
  (a.next ?? "9999").localeCompare(b.next ?? "9999") ||
  (a.next ? (a.schedule?.startsAt ?? 0) - (b.schedule?.startsAt ?? 0) : 0) ||
  a.name.localeCompare(b.name, lang);

const useList = () => {
  const { i18n } = useTranslation();
  return (items: string[]) =>
    new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(items);
};

/** The named people's names, in the reader's order. */
// Names only fill rows drawn once the groups have loaded.
function useNames(people: GroupPerson[] = []) {
  const { i18n } = useTranslation();
  const byId = new Map(people.map((p) => [p.id, p]));
  return (ids: PersonId[]) =>
    ids
      .flatMap((id) => {
        const p = byId.get(id);
        return p ? [personName(p)] : [];
      })
      .toSorted((a, b) => a.localeCompare(b, i18n.language));
}

type Section = {
  id: string;
  title?: string | undefined;
  /** Why the section is empty, when it shows anyway. */
  empty?: string | undefined;
  note?: string | undefined;
  groups: ListedGroup[];
  /** Who is in a row: names of the viewer's own, or how many. */
  who: (g: ListedGroup) => string | undefined;
};

/**
 * Groups that aren't classes (issue 483), each with its next meeting (issue 962). Parents see which
 * of their children are in each, staff the ones they run and then their students', and whoever sees
 * them all, by kind. The server decides what each person gets.
 */
export function GroupsPage() {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const groups = useGroups();
  const kindName = useKindName();
  const list = useList();
  const [making, setMaking] = useState(false);
  const manages = mayManageGroups(me.person);
  const data = groups.data;
  const names = useNames(data?.people);
  const when = useWhen(data?.today ?? "");

  const count = (g: ListedGroup) => t("groups.students", { count: g.studentIds.length });
  const byKind = manages || holds(me.person, "viewStudents");
  const teacher = hasRole(me.person, "teacher");

  const sections = (): Section[] => {
    if (!data) return [];
    const sorted = data.groups.toSorted(bySoonest(i18n.language));
    if (byKind) {
      const known = new Set(data.kinds.map((k) => k.id));
      return [...data.kinds, undefined].map((kind) => ({
        id: kind?.id ?? "other",
        title: kindName(kind),
        note: kind?.private === false ? undefined : t("groups.privateKindNote"),
        groups: sorted.filter((g) => (kind ? g.kindId === kind.id : !known.has(g.kindId))),
        who: count,
      }));
    }
    const runs = sorted.filter((g) => runsGroup(me.person.id, g));
    const rest = sorted.filter((g) => !runs.includes(g));
    const taught = rest.filter((g) => g.yourStudents.length > 0);
    const children = rest.filter((g) => !taught.includes(g) && g.yourChildren.length > 0);
    const others = rest.filter((g) => !taught.includes(g) && !children.includes(g));
    // A family or a student has one plain list.
    const headed = teacher || runs.length > 0;
    return [
      {
        id: "run",
        title: t("groups.youRun"),
        empty: teacher ? t("groups.runNone") : undefined,
        groups: runs,
        who: count,
      },
      {
        id: "students",
        title: t("groups.yourStudentsIn"),
        groups: taught,
        who: (g) => list(names(g.yourStudents)),
      },
      {
        id: "children",
        title: headed ? t("groups.yourChildrenIn") : undefined,
        groups: children,
        who: (g) => list(names(g.yourChildren)),
      },
      {
        id: "others",
        title: headed ? t("groups.otherGroups") : undefined,
        groups: others,
        who: (g) => (teacher ? count(g) : undefined),
      },
    ];
  };
  const shown = sections().filter((s) => s.groups.length > 0 || s.empty);

  return (
    <Page>
      <PageHeader
        title={t("groups.title")}
        description={t("groups.description")}
        actions={
          manages && data && <Button onClick={() => setMaking(true)}>{t("groups.new")}</Button>
        }
      />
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
              : teacher || holds(me.person, "viewStudents")
                ? "groups.empty"
                : hasRole(me.person, "parent")
                  ? "groups.emptyFamily"
                  : hasRole(me.person, "student")
                    ? "groups.emptyStudent"
                    : "groups.emptyRole",
          )}
        </p>
      ) : (
        shown.map((section) => (
          <section
            key={section.id}
            aria-labelledby={section.title ? `groups-${section.id}` : undefined}
            aria-label={section.title ? undefined : t("groups.title")}
            className="flex flex-col gap-2"
          >
            {section.title && (
              <h2 id={`groups-${section.id}`} className="font-heading text-lg font-semibold">
                <bdi>{section.title}</bdi>
              </h2>
            )}
            {section.groups.length === 0 ? (
              <p className="rounded-xl border border-dashed p-4 text-muted-foreground">
                {section.empty}
              </p>
            ) : (
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {section.groups.map((group) => {
                  const who = section.who(group);
                  return (
                    <li key={group.id}>
                      <Link
                        to="/groups/$groupId"
                        params={{ groupId: group.id }}
                        className="flex min-h-11 items-center gap-3 p-4 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                      >
                        <span className="flex min-w-0 flex-1 flex-col break-words">
                          <span className="font-medium">
                            <bdi>{group.name}</bdi>
                          </span>
                          <span className="text-sm text-muted-foreground">{when.line(group)}</span>
                          {who && (
                            <span className="text-sm text-muted-foreground">
                              <bdi>{who}</bdi>
                            </span>
                          )}
                        </span>
                        {data.kinds.find((k) => k.id === group.kindId)?.private !== false && (
                          <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
                            <LockIcon aria-hidden="true" className="size-4" />
                            {t("groups.privateShort")}
                          </span>
                        )}
                        <ChevronRightIcon
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {section.note && section.groups.length > 0 && (
              <p className="text-sm text-muted-foreground">{section.note}</p>
            )}
          </section>
        ))
      )}
      {manages && data && (
        <Link
          to="/groups/settings"
          className="self-start text-sm font-medium text-primary underline"
        >
          {t("groups.settingsTitle")}
        </Link>
      )}
      {making && data && (
        <GroupDialog
          group={undefined}
          kinds={data.kinds}
          people={data.people}
          onClose={() => setMaking(false)}
        />
      )}
    </Page>
  );
}

/** The back link every page below Groups starts with. */
function BackToGroups() {
  const { t } = useTranslation();
  return (
    <Link
      to="/groups"
      className="inline-flex min-h-6 items-center gap-1 self-start text-sm text-primary underline"
    >
      <ArrowLeftIcon aria-hidden="true" className="size-4 rtl:rotate-180" />
      {t("groups.title")}
    </Link>
  );
}

/**
 * One group (issue 962): when it meets next, the weekly times, who runs it and the students this
 * person may see, with "Take attendance" as the one main button on a meeting day for its staff.
 */
export function GroupPage({ groupId }: { groupId: string }) {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const query = useGroup(groupId);
  const kindName = useKindName();
  const list = useList();
  const navigate = useNavigate();
  const setAttendance = useSetGroupAttendance();
  // The group as it was when its editor opened; each round starts the editor again.
  const [editing, setEditing] = useState<Editing>();
  const data = query.data;
  const group = data?.groups[0];
  const names = useNames(data?.people);
  const when = useWhen(data?.today ?? "");

  const manages = mayManageGroups(me.person);
  const runs = !!group && runsGroup(me.person.id, group);
  const families = useGroupRecipients(groupId, !!group && (runs || manages));
  const takes =
    !!data?.attendance && !!group?.takesAttendance && (runs || data.officeMarks.includes(group.id));
  const register = useGroupRegisterToday(groupId, takes);

  // Outside the guard below, at the same place in both: a group someone deleted must not take what
  // was typed with it before the person has read that it was deleted.
  const editor = editing && (
    <GroupDialog
      key={editing.round}
      group={editing.group}
      kinds={editing.kinds}
      people={editing.people}
      reopen={(theirs) => setEditing({ ...theirs, round: editing.round + 1 })}
      onClose={() => setEditing(undefined)}
      onDeleted={() => void navigate({ to: "/groups" })}
    />
  );
  if (!data || !group)
    return (
      <>
        <Page>
          <BackToGroups />
          {query.isError ? (
            <QueryError kind={errorKind(query.error)} onRetry={query.refetch} />
          ) : (
            <ListSkeleton rows={3} />
          )}
        </Page>
        {editor}
      </>
    );

  const kind = data.kinds.find((k) => k.id === group.kindId);
  const isPrivate = kind?.private !== false;
  // Whoever gets the whole list; everyone else gets only theirs, and never a count (docs/privacy.md).
  const everyone =
    runs ||
    manages ||
    holds(me.person, "viewStudents") ||
    (hasRole(me.person, "teacher") && !isPrivate);
  const byId = new Map(data.people.map((p) => [p.id, p]));
  const students = group.studentIds
    .flatMap((id) => byId.get(id) ?? [])
    .toSorted((a, b) => personName(a).localeCompare(personName(b), i18n.language));
  const heading = everyone
    ? t("groups.students", { count: students.length })
    : group.yourStudents.length > 0
      ? t("groups.yourStudentsInIt")
      : group.yourChildren.length > 0
        ? t("groups.yourChildrenInIt")
        : t("groups.youAreIn");
  const parents = new Map(
    families.data?.students.map((f) => [f.student.id, list(f.guardians.map(personName))]),
  );
  const mayMessage = !!families.data?.students.some((f) => f.guardians.length);
  const loadError = (q: { error: unknown; refetch: () => unknown }) => (
    <QueryError kind={errorKind(q.error)} onRetry={() => void q.refetch()} />
  );
  const s = group.schedule;
  const weekly = s
    ? [
        t("groups.everyWeek", {
          days: list(s.days.map((d) => dayName(d, i18n.language, "long"))),
          hours: when.hours(s),
        }),
        s.startsOn && s.startsOn > data.today && t("groups.from", { date: longDate(s.startsOn) }),
        s.endsOn && t("groups.until", { date: longDate(s.endsOn) }),
      ]
        .filter(Boolean)
        .join(t("groups.comma"))
    : undefined;
  const nextDetail =
    group.next && s
      ? [
          s.room,
          Date.parse(group.next) - Date.parse(data.today) > 86_400_000 && longDate(group.next),
        ]
          .filter(Boolean)
          .join(" · ")
      : undefined;
  const taking = takes && register.data?.meets && register.data.entries.length > 0;

  return (
    <>
      <Page>
        <BackToGroups />
        <PageHeader
          title={group.name}
          description={`${kindName(kind)} · ${t("groups.runByNames", {
            names: list(names([...new Set([group.ownerId, ...group.staffIds])])),
          })}`}
          actions={
            taking &&
            (register.data?.taken ? (
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <statusIcon.done aria-hidden="true" className="size-4" />
                {t("groups.attendanceTaken")}
                <Link
                  to="/groups/$groupId/attendance"
                  params={{ groupId: group.id }}
                  aria-label={t("groups.changeAttendanceNamed", { name: group.name })}
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  {t("groups.change")}
                </Link>
              </span>
            ) : (
              <Link
                to="/groups/$groupId/attendance"
                params={{ groupId: group.id }}
                aria-label={t("groups.takeAttendanceNamed", { name: group.name })}
                className={buttonVariants({})}
              >
                {t("groups.takeAttendance")}
              </Link>
            ))
          }
        />
        <section aria-labelledby="group-next" className="rounded-xl border bg-card p-4 sm:p-5">
          <h2 id="group-next" className="text-sm text-muted-foreground">
            {t("groups.nextMeeting")}
          </h2>
          <p className="font-heading text-xl font-bold">
            {group.next && s
              ? `${when.day(group.next)}${t("groups.comma")}${when.hours(s)}`
              : when.none(s)}
          </p>
          {nextDetail && <p className="text-muted-foreground break-words">{nextDetail}</p>}
          {weekly && <p className="mt-3 text-sm text-muted-foreground">{weekly}</p>}
        </section>
        {register.isError && !register.data && loadError(register)}
        {families.isError && !families.data && loadError(families)}
        {families.data?.some && (
          <p className="text-sm text-muted-foreground">{t("groups.notEveryFamily")}</p>
        )}
        {/* Loaded only for who runs or manages it. Never says why, or about whom. */}
        {families.data && !families.data.some && !mayMessage && students.length > 0 && (
          <p className="text-sm text-muted-foreground">{t("groups.noFamily")}</p>
        )}
        {(mayMessage || manages) && (
          <div className="flex flex-wrap gap-2">
            {mayMessage && (
              <Link
                to="/inbox"
                search={{ compose: true, group: group.id }}
                className={cn(buttonVariants({ variant: "outline" }))}
              >
                {t("groups.messageFamilies")}
              </Link>
            )}
            {manages && (
              <Button
                variant="outline"
                onClick={() =>
                  setEditing({ group, kinds: data.kinds, people: data.people, round: 0 })
                }
              >
                {t("groups.changeGroup")}
              </Button>
            )}
          </div>
        )}
        <section aria-labelledby="group-students" className="flex flex-col gap-2">
          <h2 id="group-students" className="font-heading text-lg font-semibold">
            {heading}
          </h2>
          {students.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-muted-foreground">
              {t("groups.noStudents")}
            </p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {students.map((p) => (
                <li key={p.id} className="flex flex-col p-4 break-words">
                  <span className="font-medium">
                    <bdi>{personName(p)}</bdi>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    <bdi>
                      {[p.gradeLevel !== undefined && gradeName(p.gradeLevel), parents.get(p.id)]
                        .filter(Boolean)
                        .join(" · ")}
                    </bdi>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {isPrivate && (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <LockIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {t(
                everyone || group.yourStudents.length > 0
                  ? "groups.private"
                  : "groups.privateFamily",
              )}
            </p>
          )}
        </section>
        {data.attendance && (group.ownerId === me.person.id || manages) && (
          <label className="flex min-h-6 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={group.takesAttendance}
              disabled={setAttendance.isPending}
              onChange={(e) =>
                setAttendance.mutate(
                  { id: group.id, on: e.target.checked },
                  {
                    onError: () => toast.add({ title: t("groups.saveFailed"), type: "error" }),
                  },
                )
              }
            />
            {t("groups.takesAttendance")}
          </label>
        )}
      </Page>
      {editor}
    </>
  );
}

/** The school's group kinds and its attendance switch, for people who manage groups (issue 962). */
export function GroupSettingsPage() {
  const { t } = useTranslation();
  const me = useMe();
  const groups = useGroups();
  const allow = useAllowGroupAttendance();
  const manages = mayManageGroups(me.person);
  const data = groups.data;

  return (
    <Page>
      <BackToGroups />
      <PageHeader title={t("groups.settingsTitle")} description={t("groups.kindsHelp")} />
      {!manages ? (
        <QueryError kind="forbidden" onRetry={groups.refetch} />
      ) : !data ? (
        groups.isError ? (
          <QueryError kind={errorKind(groups.error)} onRetry={groups.refetch} />
        ) : (
          <ListSkeleton rows={3} />
        )
      ) : (
        <>
          <section aria-labelledby="group-kinds" className="flex max-w-2xl flex-col gap-3">
            <h2 id="group-kinds" className="font-heading text-lg font-semibold">
              {t("groups.kindsTitle")}
            </h2>
            <Reopenable current={data}>
              {(opened, reopen) => (
                <KindsForm
                  opened={opened}
                  kinds={data.kinds}
                  groups={data.groups}
                  reopen={reopen}
                />
              )}
            </Reopenable>
          </section>
          <div className="flex max-w-2xl items-start gap-3 rounded-xl border bg-card p-4">
            <input
              id="allow-group-attendance"
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              aria-describedby="allow-group-attendance-help"
              checked={data.attendance}
              disabled={allow.isPending}
              onChange={(e) =>
                allow.mutate(
                  { allowed: e.target.checked },
                  { onError: () => toast.add({ title: t("groups.saveFailed"), type: "error" }) },
                )
              }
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
        </>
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

/** What the group's editor opens with. */
type Opened = {
  group: StudentGroup & { version?: string | undefined };
  kinds: GroupKind[];
  people: GroupPerson[];
};
type Editing = Opened & { round: number };

function GroupDialog({
  group,
  kinds,
  people,
  reopen,
  onClose,
  onDeleted,
}: {
  group: Opened["group"] | undefined;
  kinds: GroupKind[];
  people: GroupPerson[];
  /** Starts the editor again from the group as it is now. */
  reopen?: (theirs: Opened) => void;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const kindName = useKindName();
  const save = useSaveGroup();
  const remove = useDeleteGroup();
  const loadGroups = useLoadGroups();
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

  const send = (version: string | undefined) => {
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
        version,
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
  const versioned = useVersionedSave({
    opened: group?.version,
    isNew: !group,
    error: save.error,
    saving: save.isPending,
    load: async () => {
      const data = await loadGroups();
      const now = data.groups.find((g) => g.id === group?.id);
      return now ? { group: now, kinds: data.kinds, people: data.people } : null;
    },
    reopen: (theirs) => reopen?.(theirs),
    send,
  });
  const deleted = !!group && versioned.problem?.kind === "notFound";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            versioned.save();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {group ? t("groups.editNamed", { name: group.name }) : t("groups.new")}
            </DialogTitle>
            <DialogDescription>{t("groups.dialogHelp")}</DialogDescription>
          </DialogHeader>
          {/* Still while the other version loads: what is typed now would be lost. */}
          <div inert={versioned.loading} className="flex flex-col gap-5">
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
          </div>
          {problem && <ErrorText>{problem}</ErrorText>}
          <SaveProblem of={versioned} refused={t("groups.saveFailed")} />
          {remove.isError && <ErrorText>{t("groups.saveFailed")}</ErrorText>}
          <DialogFooter>
            {group && !deleted && (
              <Button
                type="button"
                variant="destructive"
                className="sm:me-auto"
                disabled={remove.isPending || versioned.loading}
                onClick={() =>
                  remove.mutate(
                    { id: group.id },
                    {
                      onSuccess: () => {
                        toast.add({ title: t("groups.deleted", { name: group.name }) });
                        onClose();
                        onDeleted?.();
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
            <Button type="submit" disabled={save.isPending || versioned.blocked}>
              {t("groups.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Groups and kinds as the list answers. */
type GroupData = Awaited<ReturnType<ReturnType<typeof useLoadGroups>>>;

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
    // The box may still show the name in the language it opened in.
    const same = was && [shown, ...shownIn].some((in_) => name === in_(was));
    return { ...r, name: same ? was.name : name };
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
function KindsForm({
  opened,
  kinds,
  groups,
  reopen,
}: {
  /** The list as the form opened. */
  opened: GroupData;
  /** As stored now, to say what is still unsaved. */
  kinds: GroupKind[];
  groups: StudentGroup[];
  reopen: (theirs: GroupData) => void;
}) {
  const { t, i18n } = useTranslation();
  const kindName = useKindName();
  const save = useSaveGroupKinds();
  const loadGroups = useLoadGroups();
  const shownIn = Object.keys(i18n.options.resources ?? {}).map((lng) =>
    kindNameIn(i18n.getFixedT(lng)),
  );
  const ids = useId();
  // A starting kind shows in the reader's language; saved unchanged, it keeps its stored name.
  const [rows, setRows] = useState(opened.kinds.map((k) => ({ ...k, name: kindName(k) })));
  const [problem, setProblem] = useState<string>();
  const words = (list: GroupKind[]) =>
    JSON.stringify(list.map((k) => [k.id, k.name.trim(), k.private]));
  const edited = kindsToSave(rows, kinds, kindName, shownIn);
  const unsaved = edited.kind !== "ok" || words(edited.kinds) !== words(kinds);
  // Asks before a link, the back button, a reload or a closed tab drops the changes.
  const leaving = useBlocker({
    shouldBlockFn: () => unsaved,
    enableBeforeUnload: () => unsaved,
    withResolver: true,
  });
  const update = (id: string, change: Partial<GroupKind>) => {
    setRows(rows.map((r) => (r.id === id ? { ...r, ...change } : r)));
    setProblem(undefined);
  };

  const send = (version: string | undefined) => {
    const out = kindsToSave(rows, kinds, kindName, shownIn);
    if (out.kind !== "ok") {
      setProblem(t(out.kind === "noName" ? "groups.kindNameNeeded" : "groups.kindNameTaken"));
      return;
    }
    save.mutate(
      { kinds: out.kinds, version },
      {
        onSuccess: (saved) => {
          versioned.saved(saved.version);
          toast.add({ title: t("groups.kindsSaved"), type: "success" });
        },
      },
    );
  };
  const versioned = useVersionedSave({
    opened: opened.kindsVersion,
    error: save.error,
    saving: save.isPending,
    load: loadGroups,
    reopen,
    send,
  });

  return (
    <form
      noValidate
      className="flex flex-col gap-5 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        versioned.save();
      }}
    >
      <ul inert={versioned.loading} className="flex flex-col gap-4">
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
      {/* An open kind shows its members to more staff, also where the other version had closed it. */}
      <SaveProblem
        of={versioned}
        refused={t("groups.saveFailed")}
        note={rows.some((r) => !r.private) && t("groups.mineKinds")}
      />
      <Button type="submit" className="self-start" disabled={save.isPending || versioned.blocked}>
        {t("groups.saveKinds")}
      </Button>
      {leaving.status === "blocked" && (
        <Dialog open onOpenChange={(open) => !open && leaving.reset()}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("groups.leaveKinds")}</DialogTitle>
              <DialogDescription>{t("groups.leaveKindsHelp")}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={leaving.proceed}>
                {t("groups.leave")}
              </Button>
              <Button type="button" onClick={leaving.reset}>
                {t("groups.stay")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </form>
  );
}
