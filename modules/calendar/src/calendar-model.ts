import type { CalendarEvent } from "@school-os/contract";
import type { View } from "./dates.ts";

/** One checkbox in the sidebar: a class, a child (for parents), school events or personal events. */
export type Cal = { key: string; label: string; bg: string; border: string };

const VIEW_KEY = "calendar-view";

export function storedView(): View | undefined {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === "month" || v === "week" || v === "agenda" ? v : undefined;
  } catch {
    return undefined;
  }
}

export function storeView(v: View) {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    // Storage can be blocked; the choice lasts for this visit only.
  }
}

const OTHER_TEACHERS_KEY = "calendar-other-teachers";
/** The sidebar calendar for other teachers' class events, which a teacher may opt into. */
export const OTHER_TEACHERS_CAL_KEY = "other-teachers";

export function storedOtherTeacherGrades(personId: string): number[] | "all" | undefined {
  try {
    const raw = localStorage.getItem(`${OTHER_TEACHERS_KEY}:${personId}`);
    if (raw === null) return undefined;
    if (raw === "true") return "all";
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    return [
      ...new Set(
        parsed.filter(
          (v): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 12,
        ),
      ),
    ].sort((a, b) => a - b);
  } catch {
    return undefined;
  }
}

export function storeOtherTeacherGrades(personId: string, grades: readonly number[]) {
  try {
    localStorage.setItem(`${OTHER_TEACHERS_KEY}:${personId}`, JSON.stringify(grades));
  } catch {
    // The setting lasts for this visit if storage is blocked.
  }
}

export const startDay = (e: CalendarEvent) => e.startsAt.slice(0, 10);
export const endDay = (e: CalendarEvent) => e.endsAt.slice(0, 10);

/** What decides which calendars an event is on: a parent filters by child, everyone else by class. */
export type CalendarScope = {
  byChild: boolean;
  sections: readonly { id: string; studentIds: readonly string[] }[];
  students: readonly { id: string; gradeLevel?: number | null | undefined }[];
  /** Grade filters selected for other teachers' class events. */
  otherSectionGrades?: readonly number[];
};

/** The calendars an event belongs to. A class test for two of a parent's children is on both. */
export function calendarKeys(e: CalendarEvent, scope: CalendarScope): string[] {
  if (e.ownerId) return ["personal"];
  const a = e.audience;
  if (a.scope === "section") {
    // Another teacher's class, shown because the teacher opted in.
    if (scope.otherSectionGrades?.length && !scope.sections.some((s) => s.id === a.sectionId))
      return [OTHER_TEACHERS_CAL_KEY];
    if (!scope.byChild) return [`section:${a.sectionId}`];
    // Work on a child's own due date belongs to that child only (issue 309).
    const kids = e.studentIds ?? scope.sections.find((s) => s.id === a.sectionId)?.studentIds ?? [];
    return kids.length ? kids.map((id) => `student:${id}`) : ["school"];
  }
  if (a.scope === "grade" && scope.byChild) {
    const kids = scope.students.filter((s) => s.gradeLevel === a.gradeLevel);
    if (kids.length) return kids.map((s) => `student:${s.id}`);
  }
  return ["school"];
}

/** Events on a school date (YYYY-MM-DD), counting every day a long event spans. */
export const eventsOn = (events: readonly CalendarEvent[], iso: string) =>
  events.filter((e) => startDay(e) <= iso && iso <= endDay(e));

/** Whether the agenda lists this event on `iso`: a long event shows once, on its first day in range. */
export const firstShownOn = (e: CalendarEvent, iso: string, rangeStart: string) =>
  (startDay(e) < rangeStart ? rangeStart : startDay(e)) === iso;
