// The only file in this module that talks to the API (ADR 0002).
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import type { LunchWeek } from "@school-os/contract";
import {
  useApi,
  usePrintSettings,
  useRefreshForPrint as useRefreshScopesForPrint,
} from "@school-os/contract/react";

/** Who is signed in. The shell has already loaded it. */
export function useMe() {
  const api = useApi();
  return useSuspenseQuery(api.core.me.queryOptions()).data;
}

/** Menus for weeks that haven't ended, who the viewer orders for, and their orders. */
export function useLunch() {
  const api = useApi();
  return useQuery(api.lunch.menus.queryOptions());
}

export function useOrderLunch() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.lunch.order.mutationOptions({
      onSettled: () => queryClient.invalidateQueries({ queryKey: api.lunch.key() }),
    }),
  );
}

/** One week's menu as stored now, for "load theirs". */
export function useLoadLunchWeek() {
  const api = useApi();
  const queryClient = useQueryClient();
  return async (startsOn: string) => {
    const { weeks } = await queryClient.fetchQuery({
      ...api.lunch.menus.queryOptions(),
      staleTime: 0,
    });
    return weeks.find((w) => w.startsOn === startsOn) ?? null;
  };
}

export function useSaveLunchWeek() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.lunch.saveWeek.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: api.lunch.key() }),
    }),
  );
}

/** Every order in a week, for the office. */
export function useLunchList(week: Pick<LunchWeek, "startsOn">) {
  const api = useApi();
  return useQuery(api.lunch.list.queryOptions({ input: { startsOn: week.startsOn } }));
}

/**
 * Every week's order list at once, for the printout: `ready` only when all have loaded, so paper
 * never carries part of the hand-out list. Shares the cache with useLunchList.
 */
export function useLunchLists(weeks: readonly Pick<LunchWeek, "startsOn">[]) {
  const api = useApi();
  return useQueries({
    queries: weeks.map((w) => api.lunch.list.queryOptions({ input: { startsOn: w.startsOn } })),
    combine: (results) => {
      if (results.some((r) => r.isError)) return { kind: "failed" as const };
      // A list being refetched, or whose refetch is paused offline, may be stale: wait for it,
      // so paper never misses a recent order.
      const lists = results.flatMap((r) =>
        r.isSuccess && r.fetchStatus === "idle" ? [r.data] : [],
      );
      return lists.length === results.length
        ? { kind: "ready" as const, lists }
        : { kind: "loading" as const };
    },
  });
}

export function useLunchSettings() {
  const api = useApi();
  return useQuery(api.lunch.settings.queryOptions());
}

export function useSaveLunchSettings() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.lunch.saveSettings.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: api.lunch.key() }),
    }),
  );
}

export { usePrintSettings };

/** Asks again for everything this screen's printout shows (issue 672). */
export const useRefreshForPrint = () => useRefreshScopesForPrint(["lunch"]);
