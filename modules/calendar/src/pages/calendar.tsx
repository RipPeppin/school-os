import { hasRole, holds, isSchoolEvent } from "@school-os/contract";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { arSA, enUS } from "react-day-picker/locale";
import type { CalendarEvent, ClassColor, Person, SectionId } from "@school-os/contract";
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
  storedOtherTeacherSections,
  storedOtherTeachers,
  storedView,
  storeOtherTeacherSections,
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
import { SchoolEventDialog } from "../components/school-event-dialog.tsx";
import { addDays, isoDate, parseLocal, step, viewRange } from "../dates.ts";
import type { View } from "../dates.ts";
import { useFormats } from "../formats.ts";
import {
  useCalendarEvents,
  useCalendarOtherSections,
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
    sectionIds: SectionId[];
  } | null>(null);
  const storedSectionIds =
    otherTeachersChoice?.personId === me.person.id
      ? otherTeachersChoice.sectionIds
      : storedOtherTeacherSections(me.person.id);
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
  // Shared events (issue 360): null is closed, `event: null` adds one.
  const manages = holds(me.person, "manageCalendar");
  const [schoolEvent, setSchoolEvent] = useState<{ event: CalendarEvent | null } | null>(null);

  const { start, end } = viewRange(view, cursor);
  const sections = useCalendarSections();
  const otherSections = useCalendarOtherSections(teacher);
  const rawSelectedOtherSectionIds =
    otherTeachersChoice?.personId === me.person.id
      ? otherTeachersChoice.sectionIds
      : (storedSectionIds ??
        (storedOtherTeachers(me.person.id)
          ? (otherSections.data ?? []).map((section) => section.id)
          : []));
  const selectedOtherSectionIds =
    otherSections.data === undefined
      ? []
      : rawSelectedOtherSectionIds.filter((sectionId) =>
          otherSections.data?.some((section) => section.id === sectionId),
        );
  const includeOtherSections = teacher && selectedOtherSectionIds.length > 0;
  const events = useCalendarEvents(
    isoDate(start),
    isoDate(addDays(end, -1)),
    includeOtherSections,
    selectedOtherSectionIds,
  );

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
    includeOtherSections,
    otherSectionIds: selectedOtherSectionIds,
  };

  const calOf = (e: CalendarEvent) =>
    calByKey.get(calendarKeys(e, scope)[0] ?? "school") ?? schoolCal;
  // After the teacher opts out, other classes' events still held from the last load stay hidden.
  // Whoever manages shared events sees every class's, so they can change them (issue 360).
  const ownSection = (e: CalendarEvent, a = e.audience) =>
    a.scope !== "section" ||
    (manages && isSchoolEvent(e)) ||
    selectedOtherSectionIds.includes(a.sectionId) ||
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

  const setOtherSections = (sectionIds: readonly SectionId[]) => {
    const next = [...new Set(sectionIds)];
    storeOtherTeacherSections(me.person.id, next);
    setOtherTeachersChoice({ personId: me.person.id, sectionIds: next });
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
  };

  return (
    <Page>
      <PageHeader
        title={t("calendar.title")}
        actions={
          <>
            {manages && (
              <Button variant="outline" onClick={() => setSchoolEvent({ event: null })}>
                <PlusIcon data-icon="inline-start" aria-hidden="true" />
                {t("calendar.schoolEvent.button")}
              </Button>
            )}
            <Button onClick={() => setAdding(true)}>
              <PlusIcon data-icon="inline-start" aria-hidden="true" />
              {t("calendar.newEvent.button")}
            </Button>
          </>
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
              className="me-auto font-heading text-lg font-bold"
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

          {/* Class events are told apart by the reader's own classes, so both must load (issue 427). */}
          {events.isPending || sections.isPending ? (
            <Skeleton aria-busy="true" aria-label={t("calendar.loading")} className="h-[32rem]" />
          ) : events.isError || sections.isError ? (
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
            <legend className="mb-2 font-heading font-bold">{t("calendar.calendars.title")}</legend>
            {cals
              .filter(({ key }) => key !== OTHER_TEACHERS_CAL_KEY)
              .map(({ key, label, bg }) => (
                <label key={key} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    aria-label={label}
                    checked={!hidden.has(key)}
                    onCheckedChange={(on) => toggle(key, on)}
                  />
                  <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-full", bg)} />
                  <bdi>{label}</bdi>
                </label>
              ))}
          </fieldset>
          {teacher && (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-2 font-heading font-bold">
                {t("calendar.calendars.otherTeachers")}
              </legend>
              <p className="text-sm text-muted-foreground">
                {t("calendar.calendars.otherTeachersHelp")}
              </p>
              {(otherSections.data?.length ?? 0) > 0 && (
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <Checkbox
                    aria-label={t("calendar.calendars.otherTeachers")}
                    checked={selectedOtherSectionIds.length === (otherSections.data?.length ?? 0)}
                    indeterminate={
                      selectedOtherSectionIds.length > 0 &&
                      selectedOtherSectionIds.length < (otherSections.data?.length ?? 0)
                    }
                    onCheckedChange={(on) =>
                      setOtherSections(
                        on ? (otherSections.data ?? []).map((section) => section.id) : [],
                      )
                    }
                  />
                  <bdi className="font-medium">{t("calendar.calendars.otherTeachers")}</bdi>
                </label>
              )}
              {otherSections.isPending && (
                <output aria-live="polite" className="text-sm text-muted-foreground">
                  {t("calendar.loading")}
                </output>
              )}
              {otherSections.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {t("calendar.calendars.otherSectionsLoadFailed")}
                </p>
              )}
              {otherSections.data?.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {t("calendar.calendars.noOtherTeacherSections")}
                </p>
              )}
              {[...new Set((otherSections.data ?? []).map((section) => section.gradeLevel))]
                .sort((a, b) => a - b)
                .map((grade) => {
                  const gradeSections = (otherSections.data ?? []).filter(
                    (section) => section.gradeLevel === grade,
                  );
                  const selectedInGrade = gradeSections.filter((section) =>
                    selectedOtherSectionIds.includes(section.id),
                  );
                  const allSelected = selectedInGrade.length === gradeSections.length;
                  const indeterminate =
                    selectedInGrade.length > 0 && selectedInGrade.length < gradeSections.length;
                  return (
                    <div key={grade} className="flex flex-col gap-1">
                      <label className="flex min-h-11 items-center gap-2 text-sm">
                        <Checkbox
                          aria-label={t("calendar.calendars.grade", {
                            grade: grade === 0 ? "K" : grade,
                          })}
                          checked={allSelected}
                          indeterminate={indeterminate}
                          onCheckedChange={(on) =>
                            setOtherSections(
                              on
                                ? [
                                    ...selectedOtherSectionIds,
                                    ...gradeSections.map((section) => section.id),
                                  ]
                                : selectedOtherSectionIds.filter(
                                    (sectionId) =>
                                      !gradeSections.some((section) => section.id === sectionId),
                                  ),
                            )
                          }
                        />
                        <bdi>
                          {t("calendar.calendars.grade", {
                            grade: grade === 0 ? "K" : grade,
                          })}
                        </bdi>
                      </label>
                      {selectedInGrade.length > 0 &&
                        gradeSections.map((section) => (
                          <label
                            key={section.id}
                            className="flex min-h-11 items-center gap-2 ps-5 text-sm"
                          >
                            <Checkbox
                              aria-label={section.courseName}
                              checked={selectedOtherSectionIds.includes(section.id)}
                              onCheckedChange={(on) =>
                                setOtherSections(
                                  on
                                    ? [...selectedOtherSectionIds, section.id]
                                    : selectedOtherSectionIds.filter(
                                        (sectionId) => sectionId !== section.id,
                                      ),
                                )
                              }
                            />
                            <bdi>{section.courseName}</bdi>
                          </label>
                        ))}
                    </div>
                  );
                })}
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
        onEdit={
          manages && selected && isSchoolEvent(selected)
            ? () => {
                setSchoolEvent({ event: selected });
                setSelected(null);
                setLinkedId(undefined);
              }
            : undefined
        }
      />
      <DayDialog
        day={openDay}
        events={openDay ? onDay(openDay) : []}
        calOf={calOf}
        fmt={fmt}
        onClose={() => setOpenDay(null)}
        onSelect={(e) => {
          setOpenDay(null);
          setSelected(e);
        }}
        onOpenOtherTeachers={(others) => {
          setOpenDay(null);
          setOpenOtherTeacherEvents(others);
        }}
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
      <SchoolEventDialog
        open={schoolEvent !== null}
        event={schoolEvent?.event ?? null}
        defaultDay={cursor}
        onClose={(saved) => {
          setSchoolEvent(null);
          if (saved) setCursor(saved);
        }}
      />
    </Page>
  );
}
