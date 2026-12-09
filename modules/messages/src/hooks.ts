// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Folder } from "@school-os/contract";
import { useApi } from "@school-os/contract/react";

export function useMe() {
  const api = useApi();
  return useQuery(api.people.me.queryOptions());
}

export function useMyClasses() {
  const api = useApi();
  return useQuery(api.classes.mine.queryOptions());
}

export function useConversations(input: { folder: Folder; classId?: string; q?: string }) {
  const api = useApi();
  return useQuery(api.messages.list.queryOptions({ input }));
}

export function useUnreadCount() {
  const api = useApi();
  return useQuery(api.messages.unreadCount.queryOptions());
}

export function useConversation(conversationId: string | undefined) {
  const api = useApi();
  return useQuery({
    ...api.messages.get.queryOptions({ input: { conversationId: conversationId ?? "" } }),
    enabled: !!conversationId,
  });
}

export function useRecipients(classId: string | undefined) {
  const api = useApi();
  return useQuery({
    ...api.messages.recipients.queryOptions({ input: { classId: classId ?? "" } }),
    enabled: !!classId,
  });
}

/** Every change refreshes all message queries: lists, counts and the open thread. */
function useRefresh() {
  const api = useApi();
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: api.messages.key() });
}

export function useSend() {
  const api = useApi();
  return useMutation(api.messages.send.mutationOptions({ onSuccess: useRefresh() }));
}

export function useReply() {
  const api = useApi();
  return useMutation(api.messages.reply.mutationOptions({ onSuccess: useRefresh() }));
}

export function useUpdateConversation() {
  const api = useApi();
  return useMutation(api.messages.update.mutationOptions({ onSuccess: useRefresh() }));
}
