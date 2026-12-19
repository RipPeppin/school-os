// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { refreshConfirmed, useApi } from "@school-os/contract/react";

export function useMe() {
  const api = useApi();
  return useQuery(api.core.me.queryOptions());
}

/**
 * The school's print settings, asked for again when a printable screen opens, since the
 * principal may have changed them since (issue 672). "loading" until that answer is in.
 */
export function usePrintSettings() {
  const api = useApi();
  const me = useQuery({ ...api.core.me.queryOptions(), refetchOnMount: "always" });
  if (me.fetchStatus !== "idle") return "loading" as const;
  return me.isError
    ? ("failed" as const)
    : me.isSuccess
      ? me.data.school.print
      : ("loading" as const);
}

/** Surveys to answer, and for staff who run surveys, every survey with its counts. */
export function useSurveys() {
  const api = useApi();
  return useQuery(api.surveys.list.queryOptions());
}

/** A closed survey's counts; nothing is fetched until one is picked. */
export function useSurveyResults(id: string | undefined) {
  const api = useApi();
  return useQuery({
    ...api.surveys.results.queryOptions({ input: { id: id ?? "" } }),
    enabled: id !== undefined,
  });
}

function useRefresh() {
  const api = useApi();
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: api.surveys.key() });
}

export function useCreateSurvey() {
  const api = useApi();
  const onSettled = useRefresh();
  return useMutation(api.surveys.create.mutationOptions({ onSettled }));
}

export function useAnswerSurvey() {
  const api = useApi();
  const onSettled = useRefresh();
  return useMutation(api.surveys.answer.mutationOptions({ onSettled }));
}

export function useCloseSurvey() {
  const api = useApi();
  const onSettled = useRefresh();
  return useMutation(api.surveys.close.mutationOptions({ onSettled }));
}

export function useSetSurveyRules() {
  const api = useApi();
  const onSettled = useRefresh();
  return useMutation(api.surveys.setRules.mutationOptions({ onSettled }));
}

/** Asks again for everything a printout of this screen shows, for the Print button: `true` once all of it is fresh (issue 672). */
export function useRefreshForPrint() {
  const client = useQueryClient();
  return (deadline: number) => refreshConfirmed(client, ["core.me", "surveys"], deadline);
}
