// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useApi,
  usePrintSettings,
  useRefreshForPrint as useRefreshScopesForPrint,
} from "@school-os/contract/react";

export function useMe() {
  const api = useApi();
  return useQuery(api.core.me.queryOptions());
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

export { usePrintSettings };

/** Asks again for everything this screen's printout shows (issue 672). */
export const useRefreshForPrint = () => useRefreshScopesForPrint(["surveys"]);
