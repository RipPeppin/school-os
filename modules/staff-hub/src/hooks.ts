import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createContext, useEffect, useRef, useState } from "react";
import {
  errorKind,
  hubSend,
  usesStaffHub,
  type ApiClient,
  type HubAddress,
  type HubFilter,
  type HubHistory,
  type HubSend,
  type HubTarget,
} from "@school-os/contract";
import {
  refresh,
  useApi,
  useFiles,
  useOutbox,
  useRetainedChanges,
} from "@school-os/contract/react";
import {
  draftAddress,
  dropDraftQuote,
  finishStaffDraft,
  forgetDraft,
  savedAddresses,
  setSessionOnly,
  useSessionOnly,
} from "./draft.ts";

const liveReads = [
  "staffHub.directory",
  "staffHub.inbox",
  "staffHub.activity",
  "staffHub.history",
  "staffHub.resolutions",
  "staffHub.destinations",
  "staffHub.scheduled",
  "staffHub.reports",
] as const;

/** One cancellable wait per signed-in tab, including when a different module is open.
 * Only the version crosses the wait. Each affected view loads its own authorized page. */
type Update = Extract<Awaited<ReturnType<ApiClient["staffHub"]["pulse"]>>, { kind: "updated" }>;
export const ReadingTopic = createContext<(topicId: string | undefined) => void>(() => undefined);
export const StaffStatus = createContext<Update | undefined>(undefined);

/** Recheck destination and source IDs. No draft text, filenames or quotes leave the device. */
async function checkDrafts(
  api: ReturnType<typeof useApi>["staffHub"],
  signal: AbortSignal,
  retained?: ReturnType<typeof useRetainedChanges>,
) {
  const local: { address: HubAddress; queuedKey?: string }[] = savedAddresses().map((address) => ({
    address,
  }));
  const queue = retained?.("staffHub.send");
  const invalid = new Map<string, "revoked">();
  for (const { input, key } of queue?.items ?? []) {
    const parsed = hubSend.safeParse(input);
    if (!parsed.success) {
      invalid.set(key, "revoked");
      continue;
    }
    const { target, quote, clientId } = parsed.data;
    local.push({ address: draftAddress(target, quote, clientId), queuedKey: key });
  }
  queue?.clear(invalid);
  const pages = Array.from({ length: Math.ceil(local.length / 250) }, (_, i) =>
    local.slice(i * 250, (i + 1) * 250),
  );
  const results = await Promise.all(
    pages.map(async (page) => {
      const addresses = page.map((item) => item.address);
      const rows = await api.destinations.call({ addresses }, { signal });
      signal.throwIfAborted();
      const visible = new Map(rows.map((r) => [r.index, r]));
      const outcomes = new Map<string, "sent" | "revoked">();
      const accessible = page.flatMap(({ address, queuedKey }, index) => {
        const row = visible.get(index);
        if (queuedKey !== undefined) {
          if (!row || row.quoteChanged)
            outcomes.set(queuedKey, row?.replySent ? "sent" : "revoked");
        } else if (!row) forgetDraft(address);
        else if (row.quoteChanged) dropDraftQuote(address);
        return row ? [{ ...row, address }] : [];
      });
      queue?.clear(outcomes);
      return accessible;
    }),
  );
  return results.flat();
}
/** Unsaved drafts have no entry for the background storage check. */
export function useTemporaryQuoteChanged(target: HubTarget, quote: HubSend["quote"]) {
  const api = useApi().staffHub;
  const address = quote && draftAddress(target, quote);
  return useQuery({
    queryKey: [...api.destinations.key(), "temporary", address],
    enabled: !!address,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!address) return false;
      const [row] = await api.destinations.call({ addresses: [address] }, { signal });
      return !row || !!row.quoteChanged;
    },
  }).data;
}
export function useDraftList() {
  const api = useApi().staffHub;
  return useQuery({
    queryKey: [...api.destinations.key(), "drafts"],
    gcTime: 0,
    queryFn: ({ signal }) => checkDrafts(api, signal),
  });
}

export function useLocalSaving() {
  const retained = useRetainedChanges();
  const temporary = useSessionOnly();
  const apply = (active: boolean) => {
    if (active && retained?.("staffHub.send")?.items.length) return "finishOutbox";
    return setSessionOnly(active) ? null : "cannotChangeStorage";
  };
  return { temporary, apply };
}

export function useStaffLive(enabled: boolean, watch: string | undefined) {
  const api = useApi().staffHub;
  const retained = useRetainedChanges();
  const client = useQueryClient();
  const previous = useRef<Update | undefined>(undefined);
  const pulse = useQuery<Update | null>({
    queryKey: [...api.pulse.key(), "live", watch],
    enabled,
    // Polling has its own clock. An import or an offline save refreshing every
    // screen must never wait for this long poll to return.
    staleTime: "static",
    gcTime: 0,
    retry: false,
    placeholderData: (old) => old,
    refetchIntervalInBackground: true,
    refetchInterval: (q) => (q.state.status === "error" ? 10000 : 750),
    queryFn: async ({ signal }) => {
      const last = previous.current;
      const result = await api.pulse.call(
        { after: last?.version ?? "", wait: !!last, watch },
        { signal },
      );
      signal.throwIfAborted();
      if (result.kind === "idle") {
        if (result.typing && watch) void refresh(client, ["staffHub.history"]);
        return last ?? null;
      }
      previous.current = result;
      if (last && last.version !== result.version) {
        client.removeQueries({ queryKey: api.key(), type: "inactive" });
        void refresh(client, liveReads);
      }
      return result;
    },
  });
  const revoked = pulse.isError && errorKind(pulse.error) === "forbidden";
  useEffect(() => {
    if (revoked || !enabled || pulse.data?.enabled === false) {
      savedAddresses().forEach(forgetDraft);
      const queue = retained?.("staffHub.send");
      queue?.clear(new Map(queue.items.map(({ key }) => [key, "revoked"])));
      return undefined;
    }
    if (!pulse.data) return undefined;
    const controller = new AbortController();
    // Offline or aborted checks never clear a draft. The next update rechecks access.
    void checkDrafts(api, controller.signal, retained).catch(() => undefined);
    return () => controller.abort();
  }, [pulse.data, enabled, revoked, api, retained]);
  useEffect(() => {
    if (!revoked && !enabled) previous.current = undefined;
    if (!revoked) return;
    previous.current = undefined;
    client.removeQueries({ queryKey: api.key(), type: "inactive" });
    void refresh(client, ["core.me", ...liveReads]);
  }, [revoked, enabled, client, api]);
  return {
    status: enabled && !revoked ? (pulse.data ?? undefined) : undefined,
    reconnecting: enabled && !revoked && (pulse.isError || pulse.isPaused),
  };
}

export function useDirectory() {
  const api = useApi();
  const me = useSuspenseQuery(api.core.me.queryOptions()).data;
  const staff = usesStaffHub(me.person);
  const directory = useQuery({
    ...api.staffHub.directory.queryOptions(),
    enabled: staff,
    staleTime: 0,
    gcTime: 0,
  });
  return { staff, directory };
}

/** Do not start a new network request for every keystroke. */
export function useSettledPhrase(text: string) {
  const [phrase, search] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => search(text), 210);
    return () => clearTimeout(timer);
  }, [text]);
  return phrase;
}
export function useInbox(input: HubFilter, enabled = true) {
  const api = useApi().staffHub;
  return useQuery({
    ...api.inbox.queryOptions({ input }),
    enabled,
    gcTime: 0,
    refetchInterval: (q) => q.state.data?.refreshAfter ?? false,
  });
}
export function useActivity(input: HubFilter, enabled = true) {
  const api = useApi().staffHub;
  return useQuery({
    ...api.activity.queryOptions({ input }),
    enabled,
    gcTime: 0,
    refetchInterval: (q) => q.state.data?.refreshAfter ?? false,
  });
}
export function useResolutions(topicId: string, before: number | undefined) {
  const api = useApi().staffHub;
  return useQuery({ ...api.resolutions.queryOptions({ input: { topicId, before } }), gcTime: 0 });
}
export function useHistory(input: HubHistory) {
  const api = useApi().staffHub;
  // While paging through a backlog keep the initial unread message as an anchor.
  // Advancing the read marker must not move the next query to a different page.
  const first = useRef<{ cursor: HubHistory; anchor: string } | null>(null);
  return useQuery<Awaited<ReturnType<ApiClient["staffHub"]["history"]>>>({
    queryKey: api.history.queryKey({ input }),
    gcTime: 0,
    refetchInterval: (query) =>
      query.state.data?.typing.length
        ? Math.min(query.state.data.refreshAfter ?? 5000, 5000)
        : (query.state.data?.refreshAfter ?? false),
    queryFn: async ({ signal }) => {
      const anchor = first.current?.cursor === input ? first.current.anchor : undefined;
      const data = await api.history.call(anchor ? { anchor } : input, { signal });
      if (!anchor && input.firstUnread && data.newer && data.focus) {
        const row = data.messages.find((item) => item.seq === data.focus);
        if (row && !signal.aborted) first.current = { cursor: input, anchor: row.id };
      }
      return data;
    },
  });
}
export function useScheduled(after: { at: string; clientId: string } | undefined) {
  return useQuery({ ...useApi().staffHub.scheduled.queryOptions({ input: { after } }), gcTime: 0 });
}
export function useReports(
  before: { id: string; reportedAt: string; reviewed: boolean } | undefined,
) {
  return useQuery({ ...useApi().staffHub.reports.queryOptions({ input: { before } }), gcTime: 0 });
}
export function useUploads() {
  return useFiles();
}
export function usePending() {
  return useOutbox("staffHub.send").flatMap(({ input, retry, cancel }) => {
    const parsed = hubSend.safeParse(input);
    return parsed.success ? [{ send: parsed.data, retry, cancel }] : [];
  });
}

export function useRecords(enabled: boolean) {
  return useQuery({ ...useApi().core.sections.queryOptions({ input: {} }), enabled });
}

// A write refreshes the active views as soon as it returns, even if the event connection is down.
function useWrite() {
  const api = useApi().staffHub;
  const client = useQueryClient();
  return {
    api,
    onSuccess: () => {
      void refresh(client, liveReads);
    },
  };
}
export function useSend(savedKey: string) {
  const { api, onSuccess } = useWrite();
  return useMutation(
    api.send.mutationOptions({
      onSuccess: (_, submitted) => {
        finishStaffDraft(submitted, savedKey);
        onSuccess();
      },
      onError: (error) => {
        if (["conflict", "forbidden", "notFound", "topicMerged"].includes(errorKind(error)))
          onSuccess();
      },
    }),
  );
}
export function useOrganise() {
  const { api, onSuccess } = useWrite();
  return useMutation(api.organise.mutationOptions({ onSuccess }));
}
export function useAct() {
  const { api, onSuccess } = useWrite();
  return useMutation(api.act.mutationOptions({ onSuccess }));
}
export function useForward() {
  const { api, onSuccess } = useWrite();
  return useMutation(api.forward.mutationOptions({ onSuccess }));
}
export function useTopicState() {
  const { api, onSuccess } = useWrite();
  return useMutation(
    api.state.mutationOptions({
      onSuccess: (_, input) => {
        if (input.action.kind !== "typing") onSuccess();
      },
    }),
  );
}
export function usePreferences() {
  const { api, onSuccess } = useWrite();
  return useMutation(api.preferences.mutationOptions({ onSuccess }));
}
export function usePolicy() {
  const { api, onSuccess } = useWrite();
  return useMutation(api.policy.mutationOptions({ onSuccess }));
}
export function useChannel() {
  const { api, onSuccess } = useWrite();
  return useMutation(api.channel.mutationOptions({ onSuccess }));
}
export function useInspect() {
  const { api } = useWrite();
  return useMutation(api.inspect.mutationOptions());
}
export function useReview() {
  const { api, onSuccess } = useWrite();
  return useMutation(api.review.mutationOptions({ onSuccess }));
}
export function useReschedule() {
  const { api, onSuccess } = useWrite();
  return useMutation(api.reschedule.mutationOptions({ onSuccess }));
}
