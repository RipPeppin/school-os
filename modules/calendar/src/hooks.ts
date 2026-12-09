// The only file in this module that talks to the API (ADR 0002).
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "@school-os/contract/react";

export function useMyClasses() {
  const api = useApi();
  return useQuery(api.classes.mine.queryOptions());
}

/** Events from `from` (inclusive) to `to`, both ISO datetimes. Keeps the last range on screen while the next loads. */
export function useCalendarEvents(from: string, to: string) {
  const api = useApi();
  return useQuery({
    ...api.calendar.legacyEvents.queryOptions({ input: { from, to } }),
    placeholderData: keepPreviousData,
  });
}

export function useAddPersonalEvent() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.calendar.createPersonal.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: api.calendar.legacyEvents.key() }),
    }),
  );
}

export function useCalendarFeed() {
  const api = useApi();
  return useQuery(api.calendar.feed.queryOptions());
}

export function useResetCalendarFeed() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.calendar.resetFeed.mutationOptions({
      onSuccess: (feed) => queryClient.setQueryData(api.calendar.feed.queryKey(), feed),
    }),
  );
}
