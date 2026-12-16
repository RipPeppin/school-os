// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AttendanceStatus } from "@school-os/contract";
import { useApi, usePendingChanges, type ApiCache } from "@school-os/contract/react";
import { z } from "zod";

export function useSectionAttendance(sectionId: string) {
  const api = useApi();
  return useQuery(api.attendance.sectionToday.queryOptions({ input: { sectionId } }));
}

/** Starts the register's fetch when a link to it is hovered or tapped; Query skips it while fresh. */
export function preloadAttendance({ api, queryClient }: ApiCache, sectionId: string) {
  void queryClient.prefetchQuery(
    api.attendance.sectionToday.queryOptions({ input: { sectionId } }),
  );
}

type Marks = Record<string, AttendanceStatus>;
/**
 * Shows the register as taken the moment it is saved; `onSaving` runs in the same update, so the
 * screen never shows the old marks in between. A refused save puts the register back and hands its
 * marks to `onError`, so the screen can keep them. `queued`: saved on this device only, to be sent
 * when the connection returns (ADR 0003).
 */
export function useTakeAttendance(options: {
  onSaving: () => void;
  onSuccess: (queued: boolean) => void;
  onError: (marks: Marks) => void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.attendance.take.mutationOptions({
      onMutate: async ({ sectionId, date, entries }) => {
        const queryKey = api.attendance.sectionToday.queryKey({ input: { sectionId } });
        await queryClient.cancelQueries({ queryKey });
        const before = queryClient.getQueryData(queryKey);
        const marks: Marks = Object.fromEntries(entries.map((e) => [e.studentId, e.status]));
        if (before?.date === date)
          queryClient.setQueryData(queryKey, {
            ...before,
            taken: true,
            entries: before.entries.map((e) => ({ ...e, status: marks[e.student.id] ?? e.status })),
          });
        options.onSaving();
        return { queryKey, before, marks };
      },
      onError: (_error, _input, context) => {
        if (context) queryClient.setQueryData(context.queryKey, context.before);
        options.onError(context?.marks ?? {});
      },
      onSuccess: async (result) => {
        if (result) await queryClient.invalidateQueries({ queryKey: api.attendance.key() });
        options.onSuccess(!result);
      },
    }),
  );
}

const PendingTake = z.object({
  sectionId: z.string(),
  date: z.string(),
  entries: z.array(z.object({ studentId: z.string(), status: AttendanceStatus })),
});
/** Marks for a class and day saved on this device and not sent yet, by student; the latest wins. */
export function usePendingMarks(
  sectionId: string,
  date: string | undefined,
): Record<string, AttendanceStatus> {
  const marks: Record<string, AttendanceStatus> = {};
  for (const input of usePendingChanges("attendance.take")) {
    const take = PendingTake.safeParse(input);
    if (!take.success || take.data.sectionId !== sectionId || take.data.date !== date) continue;
    for (const e of take.data.entries) marks[e.studentId] = e.status;
  }
  return marks;
}

/** Records the reason for a mark, or changes it; the server audits it. */
export function useCorrectAttendance(options: { onSuccess: () => void; onError: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.attendance.correct.mutationOptions({
      ...options,
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: api.attendance.key() });
        options.onSuccess();
      },
    }),
  );
}

/** Fetches the daily register between two dates, for the office's export. */
export function useFetchRegister() {
  const api = useApi();
  const queryClient = useQueryClient();
  return (from: string, to: string) =>
    queryClient.fetchQuery(api.attendance.register.queryOptions({ input: { from, to } }));
}
