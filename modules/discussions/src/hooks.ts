// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { mayInClass } from "@school-os/contract";
import { useApi } from "@school-os/contract/react";

export function useMe() {
  const api = useApi();
  return useQuery(api.core.me.queryOptions());
}

/** May the viewer change grades, and so start a discussion, in this class? */
export function useMayEdit(sectionId: string) {
  const api = useApi();
  const person = useQuery(api.core.me.queryOptions()).data?.person;
  const sections = useQuery(api.core.sections.queryOptions({ input: {} }));
  const section = sections.data?.find((s) => s.id === sectionId);
  return !!person && !!section && mayInClass(person, section, "changeGrades");
}

/** A class's discussions, newest first. */
export function useDiscussions(sectionId: string) {
  const api = useApi();
  return useQuery(api.discussions.list.queryOptions({ input: { sectionId } }));
}

/** One discussion with its replies and the names of everyone in it. */
export function useDiscussion(id: string) {
  const api = useApi();
  return useQuery(api.discussions.get.queryOptions({ input: { id } }));
}

/** A class's gradebook categories, for a graded discussion. Staff only. */
export function useCategories(sectionId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    ...api.assignments.list.queryOptions({ input: { sectionId } }),
    enabled,
    select: (data) => data.categories,
  });
}

/** The signed-in student's classes, for their Discussions page. */
export function useMySections() {
  const api = useApi();
  return useQuery(api.core.sections.queryOptions({ input: {} }));
}

/** A graded discussion adds work, and an answer hands it in; both show in assignments and grades. */
function useRefresh() {
  const api = useApi();
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: api.discussions.key() }),
      queryClient.invalidateQueries({ queryKey: api.assignments.key() }),
      queryClient.invalidateQueries({ queryKey: api.gradebook.key() }),
    ]);
}

export function useCreateDiscussion() {
  const api = useApi();
  const onSettled = useRefresh();
  return useMutation(api.discussions.create.mutationOptions({ onSettled }));
}

export function useReply() {
  const api = useApi();
  const onSettled = useRefresh();
  return useMutation(api.discussions.reply.mutationOptions({ onSettled }));
}
