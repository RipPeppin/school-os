// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PersonId, type SectionId } from "@school-os/contract";
import { useApi } from "@school-os/contract/react";

/** The quiz with its answers, for the class's staff. Null before it has questions. */
export function useQuiz(assignmentId: string) {
  const api = useApi();
  return useQuery(api.quizzes.get.queryOptions({ input: { assignmentId } }));
}

/** Per question, how the class did, from each student's latest attempt (issue 200). */
export function useQuizStats(assignmentId: string) {
  const api = useApi();
  return useQuery(api.quizzes.stats.queryOptions({ input: { assignmentId } }));
}

/** The class's students, to pick whom an accommodation is for. */
export function useClassRoster(sectionId: SectionId) {
  const api = useApi();
  return useQuery(api.core.roster.queryOptions({ input: { sectionId } }));
}

/** The quiz as a student sees it, and their attempts. */
export function useQuizAttempts(assignmentId: string, studentId: string | undefined) {
  const api = useApi();
  return useQuery(
    api.quizzes.take.queryOptions({
      input: { assignmentId, ...(studentId && { studentId: PersonId.parse(studentId) }) },
    }),
  );
}

/** A quiz's questions change its points; an attempt changes the result. Both show elsewhere. */
function useRefresh() {
  const api = useApi();
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: api.quizzes.key() }),
      queryClient.invalidateQueries({ queryKey: api.assignments.key() }),
      queryClient.invalidateQueries({ queryKey: api.gradebook.key() }),
    ]);
}

export function useSaveQuiz() {
  const api = useApi();
  return useMutation(api.quizzes.save.mutationOptions({ onSuccess: useRefresh() }));
}

/** Starts an attempt, or carries on the started one; the quiz view then shows it. */
export function useStartQuiz() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.quizzes.start.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: api.quizzes.key() }),
    }),
  );
}

/** The teacher's points for an attempt's essays; the score may then count. */
export function useMarkQuiz() {
  const api = useApi();
  return useMutation(api.quizzes.mark.mutationOptions({ onSuccess: useRefresh() }));
}

export function useSubmitQuiz() {
  const api = useApi();
  return useMutation(api.quizzes.submit.mutationOptions({ onSuccess: useRefresh() }));
}
