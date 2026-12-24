// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PersonId } from "@school-os/contract";
import { useApi, useKeptWhenGone } from "@school-os/contract/react";

export { useWorkEditing } from "@school-os/contract/react";

/** The rubric, and a student's picked levels when one is given (the signed-in student by default). */
export function useRubric(assignmentId: string, studentId?: string) {
  const api = useApi();
  const query = useQuery(
    api.rubrics.get.queryOptions({
      input: { assignmentId, ...(studentId && { studentId: PersonId.parse(studentId) }) },
    }),
  );
  return { ...query, data: useKeptWhenGone(query.data, query.error, assignmentId) };
}

/** The rubric as stored now, for "load theirs". */
export function useLoadRubric(assignmentId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return () =>
    queryClient.fetchQuery({
      ...api.rubrics.get.queryOptions({ input: { assignmentId } }),
      staleTime: 0,
    });
}

/** A rubric changes the assignment's points, which show in the grading view and gradebook. */
export function useSaveRubric() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.rubrics.save.mutationOptions({
      onSuccess: () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: api.rubrics.key() }),
          queryClient.invalidateQueries({ queryKey: api.assignments.key() }),
          queryClient.invalidateQueries({ queryKey: api.gradebook.key() }),
        ]),
    }),
  );
}

export function useAssess() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.rubrics.assess.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: api.rubrics.key() }),
    }),
  );
}
