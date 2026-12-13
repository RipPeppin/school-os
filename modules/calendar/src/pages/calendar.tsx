import { hasRole, holds } from "@school-os/contract";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { arSA, enUS } from "react-day-picker/locale";
import type { CalendarEvent, ClassColor, Person } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Calendar } from "@school-os/ui/components/calendar";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { Page, PageHeader } from "@school-os/ui/components/page";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { tint } from "@school-os/ui/lib/tint";
import { cn } from "@school-os/ui/lib/utils";
import {
  calendarKeys,
  eventsOn,
  OTHER_TEACHERS_CAL_KEY,
  storedOtherTeacherGrades,
  storedView,
  storeOtherTeacherGrades,
  storeView,
  type Cal,
} from "../calendar-model.ts";
import { AddToCalendar } from "../components/add-to-calendar.tsx";
import { AgendaView, MonthView, WeekView } from "../components/calendar-views.tsx";
import {
  AddEventDialog,
  DayDialog,
  EventDialog,
  OtherTeachersDialog,
} from "../components/event-dialogs.tsx";
import { FeedSwitches } from "../components/feed-switches.tsx";
import { addDays, isoDate, parseLocal, step, viewRange } from "../dates.ts";
import type { View } from "../dates.ts";
import { useFormats } from "../formats.ts";
import {
  useCalendarEvents,
  useCalendarOtherGradeLevels,
  useCalendarSections,
  useMe,
} from "../hooks.ts";

const TINTS: ClassColor[] = ["blue", "teal", "green", "amber", "rose", "violet"];

/** `eventId` and `date` open one event, for links from other screens. */
export function CalendarPage({
  eventId,
  date,
}: { eventId?: string | undefined; date?: string | undefined } = {}) {
  const { t, i18n } = useTranslation();
  const fmt = useFormats();
  const me = useMe();
  const staff = hasRole(me.person, "teacher") || hasRole(me.person, "admin");
  const teacher = hasRole(me.person, "teacher");
  const [otherTeachersChoice, setOtherTeachersChoice] = useState<{
    personId: string;
    grades: number[];
  } | null>(null);
  const otherGradeLevels = useCalendarOtherGradeLevels(teacher);
  const storedGrades =
    otherTeachersChoice?.personId === me.person.id
      ? otherTeachersChoice.grades
      : storedOtherTeacherGrades(me.person.id);
  const selectedOtherGrades = teacher
    ? storedGrades === "all"
      ? (otherGradeLevels.data ?? [])
      : (storedGrades ?? [])
    : [];
  const includeOtherSections = selectedOtherGrades.length > 0;
  const [view, setView] = useState<View>(() => storedView() ?? (staff ? "month" : "agenda"));
  const today = parseLocal(me.today);
  const [cursor, setCursor] = useState(() => (date ? parseLocal(date) : today));
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [picked, setSelected] = useState<CalendarEvent | null>(null);
  const [linkedId, setLinkedId] = useState(eventId);
  const [openDay, setOpenDay] = useState<Date | null>(null);
  const [openOtherTeacherEvents, setOpenOtherTeacherEvents] = useState<CalendarEvent[] | null>(
    null,
  );
  const [adding, setAdding] = useState(false);

  const { start, end } = viewRange(view, cursor);
  const events = useCalendarEvents(isoDate(start), isoDate(addDays(end, -1)), selectedOtherGrades);
  const sections = useCalendarSections();

  const given = (p: Person) => (i18n.language === "ar" && p.arabicGivenName) || p.givenName;
  const tinted = (i: number) => tint[TINTS[i % TINTS.length] ?? "blue"];
  // A parent filters by child; everyone else by class.
  const byChild = hasRole(me.person, "parent");
  const schoolCal: Cal = {
    key: "school",
    label: t("calendar.calendars.school"),
    bg: "bg-muted-foreground",
    border: "border-muted-foreground",
  };
  const cals: Cal[] = [
    ...(byChild
      ? me.students.map((s) => ({ key: `student:${s.id}`, label: given(s) }))
      : (sections.data ?? []).map((s) => ({ key: `section:${s.id}`, label: s.courseName }))
    ).map((c, i) => ({ ...c, bg: tinted(i).bg, border: tinted(i).border })),
    schoolCal,
    ...(teacher
      ? [
          {
            key: OTHER_TEACHERS_CAL_KEY,
            label: t("calendar.calendars.otherTeachers"),
            bg: "bg-muted-foreground",
            border: "border-muted-foreground",
          },
        ]
      : []),
    {
      key: "personal",
      label: t("calendar.calendars.personal"),
      bg: "bg-foreground",
      border: "border-foreground",
    },
  ];
  const calByKey = new Map(cals.map((c) => [c.key, c]));
  const scope = {
    byChild,
    sections: sections.data ?? [],
    students: me.students,
    otherSectionGrades: selectedOtherGrades,
  };

  const calOf = (e: CalendarEvent) =>
    calByKey.get(calendarKeys(e, scope)[0] ?? "school") ?? schoolCal;
  // After the teacher opts out, other classes' events still held from the last load stay hidden.
  const ownSection = ({ audience: a }: CalendarEvent) =>
    a.scope !== "section" ||
    includeOtherSections ||
    (sections.data?.some((s) => s.id === a.sectionId) ?? false);
  const visible = (events.data ?? []).filter(
    (e) => ownSection(e) && calendarKeys(e, scope).some((k) => !hidden.has(k)),
  );
  const selected =
    (picked && visible.some((e) => e.id === picked.id) ? picked : null) ??
    visible.find((e) => e.id === linkedId) ??
    null;
  const onDay = (d: Date) => eventsOn(visible, isoDate(d));

  const title =
    view === "month" ? fmt.month.format(cursor) : fmt.range.formatRange(start, addDays(end, -1));

  const setOtherGrades = (grades: readonly number[]) => {
    const next = [...new Set(grades)].sort((a, b) => a - b);
    storeOtherTeacherGrades(me.person.id, next);
    setOtherTeachersChoice({ personId: me.person.id, grades: next });
  };
  const toggle = (key: string, on: boolean) => {
    setHidden((h) => {
      const next = new Set(h);
      if (on) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const viewProps = {
    today,
    start,
    end,
    onDay,
    calOf,
    fmt,
    onSelect: setSelected,
    onOpenOtherTeachers: setOpenOtherTeacherEvents,
    groupOtherTeachers: teacher,
  };

  return (
    <Page>
      <PageHeader
        title={t("calendar.title")}
        actions={
          <Button onClick={() => setAdding(true)}>
            <PlusIcon data-icon="inline-start" aria-hidden="true" />
            {t("calendar.newEvent.button")}
          </Button>
        }
      />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <section aria-labelledby="calendar-range" className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setCursor(today)}>
              {t("calendar.today")}
            </Button>
            <div className="flex">
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("calendar.previous")}
                onClick={() => setCursor((c) => step(view, c, -1))}
              >
                <ChevronLeftIcon aria-hidden="true" className="rtl:rotate-180" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("calendar.next")}
                onClick={() => setCursor((c) => step(view, c, 1))}
              >
                <ChevronRightIcon aria-hidden="true" className="rtl:rotate-180" />
              </Button>
            </div>
            <h2
              id="calendar-range"
              aria-live="polite"
              className="me-auto font-heading text-lg font-semibold"
            >
              {title}
            </h2>
            <ToggleGroup
              aria-label={t("calendar.view.label")}
              variant="outline"
              value={[view]}
              onValueChange={(v: unknown[]) => {
                const next = v[0];
                if (next === "month" || next === "week" || next === "agenda") {
                  setView(next);
                  storeView(next);
                }
              }}
            >
              <ToggleGroupItem value="month">{t("calendar.view.month")}</ToggleGroupItem>
              <ToggleGroupItem value="week">{t("calendar.view.week")}</ToggleGroupItem>
              <ToggleGroupItem value="agenda">{t("calendar.view.agenda")}</ToggleGroupItem>
            </ToggleGroup>
          </div>

          {events.isPending ? (
            <Skeleton aria-busy="true" aria-label={t("calendar.loading")} className="h-[32rem]" />
          ) : events.isError ? (
            <p role="alert">{t("calendar.loadFailed")}</p>
          ) : view === "month" ? (
            <MonthView {...viewProps} cursor={cursor} onOpenDay={setOpenDay} />
          ) : view === "week" ? (
            <WeekView {...viewProps} />
          ) : (
            <AgendaView {...viewProps} />
          )}
        </section>

        <aside aria-label={t("calendar.calendars.title")} className="flex flex-col gap-8">
          <Calendar
            mode="single"
            className="mx-auto max-lg:hidden"
            locale={i18n.language === "ar" ? arSA : enUS}
            dir={i18n.dir()}
            numerals="latn"
            weekStartsOn={0}
            selected={cursor}
            onSelect={(d: Date | undefined) => d && setCursor(d)}
            month={cursor}
            onMonthChange={(m: Date) => setCursor(m)}
            required
          />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-heading font-semibold">
              {t("calendar.calendars.title")}
            </legend>
            {cals
              .filter(({ key }) => key !== OTHER_TEACHERS_CAL_KEY)
              .map(({ key, label, bg }) => (
                <div key={key} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    aria-label={label}
                    onCheckedChange={(on) => toggle(key, on)}
                    checked={!hidden.has(key)}
                  />
                  <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-full", bg)} />
                  <span className="flex flex-col">
                    <bdi>{label}</bdi>
                  </span>
                </div>
              ))}
          </fieldset>
          {teacher && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 font-heading font-semibold">
                {t("calendar.calendars.otherTeachersGrades")}
              </legend>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <Checkbox
                  checked={includeOtherSections}
                  indeterminate={
                    includeOtherSections &&
                    selectedOtherGrades.length < (otherGradeLevels.data?.length ?? 0)
                  }
                  onCheckedChange={(on) => setOtherGrades(on ? (otherGradeLevels.data ?? []) : [])}
                />
                <span
                  aria-hidden="true"
                  className="size-3 shrink-0 rounded-full bg-muted-foreground"
                />
                <span className="font-medium">{t("calendar.calendars.otherTeachers")}</span>
              </label>
              <p className="text-sm text-muted-foreground">
                {t("calendar.calendars.otherTeachersHelp")}
              </p>
              {otherGradeLevels.isPending && (
                <output aria-live="polite" className="text-sm text-muted-foreground">
                  {t("calendar.loading")}
                </output>
              )}
              {otherGradeLevels.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {t("calendar.calendars.otherTeachersLoadFailed")}
                </p>
              )}
              {otherGradeLevels.data?.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {t("calendar.calendars.noOtherTeacherGrades")}
                </p>
              )}
              {otherGradeLevels.data?.map((grade) => (
                <label key={grade} className="flex min-h-11 items-center gap-2 text-sm">
                  <Checkbox
                    checked={selectedOtherGrades.includes(grade)}
                    onCheckedChange={(on) =>
                      setOtherGrades(
                        on
                          ? [...selectedOtherGrades, grade]
                          : selectedOtherGrades.filter((selectedGrade) => selectedGrade !== grade),
                      )
                    }
                  />
                  <bdi>{t("calendar.calendars.grade", { grade: grade === 0 ? "K" : grade })}</bdi>
                </label>
              ))}
            </fieldset>
          )}
          <AddToCalendar />
          {holds(me.person, "manageCalendarFeeds") && <FeedSwitches />}
        </aside>
      </div>

      <EventDialog
        event={selected}
        calOf={calOf}
        fmt={fmt}
        staff={staff}
        onClose={() => {
          setSelected(null);
          setLinkedId(undefined);
        }}
      />
      <DayDialog
        day={openDay}
        events={openDay ? onDay(openDay) : []}
        calOf={calOf}
        fmt={fmt}
        groupOtherTeachers={teacher}
        onClose={() => setOpenDay(null)}
        onSelect={(e) => {
          setOpenDay(null);
          setSelected(e);
        }}
        onOpenOtherTeachers={setOpenOtherTeacherEvents}
      />
      <OtherTeachersDialog
        events={openOtherTeacherEvents}
        calOf={calOf}
        fmt={fmt}
        onClose={() => setOpenOtherTeacherEvents(null)}
        onSelect={(e) => {
          setOpenOtherTeacherEvents(null);
          setSelected(e);
        }}
      />
      <AddEventDialog
        open={adding}
        defaultDay={cursor}
        onClose={(saved) => {
          setAdding(false);
          if (saved) setCursor(saved);
        }}
      />
    </Page>
  );
}
