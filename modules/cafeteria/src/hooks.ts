// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import type { LunchWeek } from "@school-os/contract";
import { useApi } from "@school-os/contract/react";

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
