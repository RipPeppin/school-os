// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { mayInClass } from "@school-os/contract";
import { useApi } from "@school-os/contract/react";

/** The viewer, the students they see (themself or their children) and the school's today. */
export function useMe() {
  const api = useApi();
  return useSuspenseQuery(api.core.me.queryOptions()).data;
}

/** May the viewer do this in this class? */
export function useMayInClass(sectionId: string, ability: "changeGrades" | "viewWork") {
  const api = useApi();
  const { person } = useMe();
  const sections = useQuery(api.core.sections.queryOptions({ input: {} }));
  const section = sections.data?.find((s) => s.id === sectionId);
  return !!section && mayInClass(person, section, ability);
}

/** One student's classes, for the family's Units page. */
export function useStudentSections(studentId: string) {
  const api = useApi();
  return useQuery(api.core.sections.queryOptions({ input: { studentId } }));
}

/** A class's units in order. Staff get hidden units too. */
export function useUnits(sectionId: string) {
  const api = useApi();
  return useQuery(api.units.list.queryOptions({ input: { sectionId } }));
}

/** The class's assignments and discussions a teacher can link from a unit. */
export function useLinkableWork(sectionId: string) {
  const api = useApi();
  const assignments = useQuery(api.assignments.list.queryOptions({ input: { sectionId } }));
  const discussions = useQuery(api.discussions.list.queryOptions({ input: { sectionId } }));
  return {
    assignments: assignments.data?.assignments.map((a) => a.assignment.lineItem) ?? [],
    discussions: discussions.data ?? [],
  };
}

function useRefresh() {
  const api = useApi();
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: api.units.key() });
}

export function useSaveUnit() {
  const api = useApi();
  const refresh = useRefresh();
  // Refused, the unit may have changed or gone; unanswered, it may be saved. The list catches up.
  return useMutation(
    api.units.save.mutationOptions({ onSuccess: refresh, onError: () => void refresh() }),
  );
}

/** The unit as it is now, for an editor whose save was refused; null once it is deleted. */
export function useLoadUnit(sectionId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      // It may link work this screen hasn't heard of.
      void queryClient.invalidateQueries({ queryKey: api.assignments.list.key() });
      void queryClient.invalidateQueries({ queryKey: api.discussions.list.key() });
      const units = await queryClient.fetchQuery({
        ...api.units.list.queryOptions({ input: { sectionId } }),
        staleTime: 0,
      });
      return units.find((u) => u.id === id) ?? null;
    },
  });
}

export function useMoveUnit() {
  const api = useApi();
  return useMutation(api.units.move.mutationOptions({ onSuccess: useRefresh() }));
}

/** Marks a practice quiz's answers. Nothing is stored, so nothing needs refreshing. */
export function usePractice() {
  const api = useApi();
  return useMutation(api.units.practice.mutationOptions());
}

export function useDeleteUnit() {
  const api = useApi();
  return useMutation(api.units.delete.mutationOptions({ onSuccess: useRefresh() }));
}

/** A class's syllabus; its body is null until the teacher writes one. */
export function useSyllabus(sectionId: string) {
  const api = useApi();
  return useQuery(api.units.syllabus.queryOptions({ input: { sectionId } }));
}

export function useSaveSyllabus() {
  const api = useApi();
  return useMutation(api.units.saveSyllabus.mutationOptions({ onSuccess: useRefresh() }));
}

/** Upload to and link to the school's file storage. */
export { useFiles } from "@school-os/contract/react";
