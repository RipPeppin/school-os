// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "@school-os/contract/react";

export function useSectionAttendance(sectionId: string) {
  const api = useApi();
  return useQuery(api.attendance.sectionToday.queryOptions({ input: { sectionId } }));
}

export function useTakeAttendance(options: { onSuccess: () => void; onError: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation(
    api.attendance.take.mutationOptions({
      ...options,
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: api.attendance.key() });
        options.onSuccess();
      },
    }),
  );
}
