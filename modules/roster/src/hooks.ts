// The only file in this module that talks to the API (ADR 0002).
import { useQuery } from "@tanstack/react-query";
import { useApi } from "@school-os/contract/react";

/** Classes the viewer may see: a teacher's own, or every class for the principal and office. */
export function useSections() {
  const api = useApi();
  return useQuery(api.core.sections.queryOptions({ input: {} }));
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
