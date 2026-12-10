// The only file in this module that talks to the API (ADR 0002).
import { useQueries, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useApi } from "@school-os/contract/react";

/** The viewer, with the school's today. */
export function useMe() {
  const api = useApi();
  return useSuspenseQuery(api.core.me.queryOptions()).data;
}

/** Classes the viewer may see: a teacher's own, or every class for the principal and office. */
export function useSections() {
  const api = useApi();
  return useQuery(api.core.sections.queryOptions({ input: {} }));
}

/** Today's attendance for each class, in the order given, so a list can show what's still to take. */
export function useSectionsAttendance(sectionIds: string[]) {
  const api = useApi();
  return useQueries({
    queries: sectionIds.map((sectionId) =>
      api.attendance.sectionToday.queryOptions({ input: { sectionId } }),
    ),
  });
}

/** The grade spread, who is falling behind and the most-missed work, for a class preview. */
export function useClassGlance(sectionId: string) {
  const api = useApi();
  return useQuery(api.gradebook.glance.queryOptions({ input: { sectionId } }));
}

export function useRoster(sectionId: string) {
  const api = useApi();
  // A refusal won't change on retry, so "Class not found" shows at once.
  return useQuery({ ...api.core.roster.queryOptions({ input: { sectionId } }), retry: false });
}

/** Announcements posted to this class, newest first. */
export function useClassAnnouncements(sectionId: string) {
  const api = useApi();
  return useQuery(
    api.announcements.list.queryOptions({
      input: {},
      select: (list) =>
        list.filter((a) => a.audience.scope === "section" && a.audience.sectionId === sectionId),
    }),
  );
}

/** The class's work and who has turned it in. */
export function useClassWork(sectionId: string) {
  const api = useApi();
  return useQuery(api.gradebook.section.queryOptions({ input: { sectionId } }));
}
