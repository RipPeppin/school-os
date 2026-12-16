// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useApi, usePendingChanges } from "@school-os/contract/react";
import { z } from "zod";

/** Who is signed in. The shell has loaded it before any screen renders. */
export function useMe() {
  const api = useApi();
  return useSuspenseQuery(api.core.me.queryOptions()).data;
}

export function useThreads() {
  const api = useApi();
  return useQuery(api.messaging.threads.queryOptions());
}

/** Unread threads outside Archived: the number beside Messages in the menu. */
export function useUnreadCount() {
  const api = useApi();
  return useQuery({
    ...api.messaging.threads.queryOptions(),
    select: (threads) => ({ count: threads.filter((t) => t.unread && !t.archived).length }),
  });
}

/** The classes the viewer may write about. Empty for parents, who reply only. */
export function useRecipients() {
  const api = useApi();
  return useQuery(api.messaging.recipients.queryOptions());
}

/** Every change refreshes the thread list, so the menu count follows at once. */
function useRefresh() {
  const api = useApi();
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: api.messaging.threads.key() });
}

export function useStart() {
  const api = useApi();
  return useMutation(api.messaging.start.mutationOptions({ onSuccess: useRefresh() }));
}

/**
 * The reply shows in the thread while it sends (usePendingReplies), so the box can clear at once.
 * `onError` gets the reply the server refused, even after the screen has closed, so it can go back
 * in the box.
 */
export function useSend({ onError }: { onError: (body: string) => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const refresh = useRefresh();
  return useMutation(
    api.messaging.send.mutationOptions({
      onError: (_error, input) => onError(input.body),
      // Undefined: queued offline (ADR 0003). usePendingReplies shows it until the server has it.
      onSuccess: async (thread) => {
        if (!thread) return;
        // The saved thread shows at once, so the reply never vanishes while the list refreshes.
        queryClient.setQueryData(api.messaging.threads.queryKey(), (threads) =>
          threads?.map((t) => (t.id === thread.id ? thread : t)),
        );
        await refresh();
      },
    }),
  );
}

const PendingReply = z.object({ threadId: z.string(), body: z.string() });
/** Replies to a thread saved on this device and not sent yet, oldest first. */
export function usePendingReplies(threadId: string): string[] {
  return usePendingChanges("messaging.send").flatMap((input) => {
    const reply = PendingReply.safeParse(input);
    return reply.success && reply.data.threadId === threadId ? [reply.data.body] : [];
  });
}

/** Principal and Office open a thread they are not in; the server records the reason. */
export function useOversee() {
  const api = useApi();
  return useMutation(api.messaging.oversee.mutationOptions());
}

export function useUpdateThread() {
  const api = useApi();
  return useMutation(api.messaging.update.mutationOptions({ onSuccess: useRefresh() }));
}
