// The only file in this module that talks to the API (ADR 0002).
// shortcut: home reads every area's procedures from here; move each area's hooks to its module when that module is ported.
import { useQueries, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useApi } from "@school-os/contract/react";

/** Who is signed in. The shell has already loaded it, so this never suspends in practice. */
export function useMe() {
  const api = useApi();
  return useSuspenseQuery(api.core.me.queryOptions()).data;
}

export function useSections(studentId?: string) {
  const api = useApi();
  return useQuery(api.core.sections.queryOptions({ input: { studentId } }));
}

export function useStudentGrades(studentId: string) {
  const api = useApi();
  return useQuery(api.gradebook.studentGrades.queryOptions({ input: { studentId } }));
}

export function useTodo(studentId: string) {
  const api = useApi();
  return useQuery(api.assignments.todo.queryOptions({ input: { studentId } }));
}

export function useToGrade() {
  const api = useApi();
  return useQuery(api.assignments.toGrade.queryOptions());
}

export function useStudentAttendance(studentId: string) {
  const api = useApi();
  return useQuery(api.attendance.forStudent.queryOptions({ input: { studentId } }));
}

/** Today's attendance for several classes at once, in the same order. */
export function useSectionsAttendance(sectionIds: string[]) {
  const api = useApi();
  return useQueries({
    queries: sectionIds.map((sectionId) =>
      api.attendance.sectionToday.queryOptions({ input: { sectionId } }),
    ),
  });
}

export function useAbsencesToday() {
  const api = useApi();
  return useQuery(api.attendance.absencesToday.queryOptions());
}

export function useThreads() {
  const api = useApi();
  return useQuery(api.messaging.threads.queryOptions());
}

/** The last real emergency alert. Only the principal may read it. */
export function useLatestAlert(enabled: boolean) {
  const api = useApi();
  return useQuery({ ...api.alerts.latest.queryOptions(), enabled });
}

export function useAnnouncements(studentId?: string) {
  const api = useApi();
  return useQuery(api.announcements.list.queryOptions({ input: { studentId } }));
}

export function useEvents(from: string, to: string, studentId?: string) {
  const api = useApi();
  return useQuery(api.calendar.events.queryOptions({ input: { from, to, studentId } }));
}
