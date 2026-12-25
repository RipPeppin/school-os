// The web app's choice of API client (AGENTS.md: apps/web owns it). The only file in apps/web that
// imports oRPC; .oxlintrc.json allows it here.
import { createORPCClient, ORPCError, type ClientLink } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ApiClient, ProcedurePath } from "@school-os/contract";
import type { QueryScope } from "@school-os/contract/react";
import { finishStaffDraft, staffSessionOnly } from "@school-os/module-staff-hub";
import {
  createOfflineQueue,
  type OfflineQueue,
  type QueuedChange,
  type Storage,
} from "./offline-queue.ts";

/** True when the server turned a call away because nobody is signed in. */
export const isSignedOut = (error: unknown) =>
  error instanceof ORPCError && error.code === "UNAUTHORIZED";

/**
 * How long a call may wait for the server. A blackholed connection then fails like an offline one,
 * so the queue's flush ends and the next one can run once the connection returns.
 */
export const CALL_TIMEOUT_MS = 20_000;

// textAll sends 20 at a time, up to 15 s each: 380 phones that all time out leave 15 s to save the report.
const ALERT_TIMEOUT_MS = 5 * 60_000;

/** Runs `call` until the browser goes offline, so a lost alert is told then and not at its long limit. */
async function whileOnline<T>(call: (offline: AbortSignal) => Promise<T>) {
  const lost = new AbortController();
  const drop = () => lost.abort(new TypeError("Went offline"));
  window.addEventListener("offline", drop);
  try {
    return await call(lost.signal);
  } finally {
    window.removeEventListener("offline", drop);
  }
}

/** A client for the school-os server at `url` (its /rpc endpoint). */
export function createServerClient(options: {
  url: string;
  /**
   * The View as person, if any. Before a call, the client signs in as them with the server's
   * development picker (`/auth/dev/sign-in`, development servers only) whenever they change.
   * Without one, calls carry the session cookie from the sign-in screen.
   */
  getViewerId?: (() => string | undefined) | undefined;
  /** The development picker refused the View as person: forget them, so later calls go as before. */
  onViewerRefused?: (() => void) | undefined;
  /** Where unsent changes wait (localStorage in the browser). */
  storage: Storage;
  /** The server answered 401 to any call: the session ended or was revoked. */
  onSignedOut?: (() => void) | undefined;
  /** Queued changes were saved: refresh what screens show (once per flush). */
  onSent?: ((changes: readonly QueuedChange[]) => Promise<unknown>) | undefined;
  /** Defaults to CALL_TIMEOUT_MS. `alerts.send` keeps its own. */
  timeoutMs?: number | undefined;
  /** Defaults to the browser's fetch; the screen tests send to the server in their own process. */
  fetch?: ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) | undefined;
}): { client: ApiClient; queue: OfflineQueue } {
  const timeout = () => AbortSignal.timeout(options.timeoutMs ?? CALL_TIMEOUT_MS);
  const send = (input: RequestInfo | URL, init?: RequestInit) =>
    (options.fetch ?? globalThis.fetch)(input, init);
  const queueable = new Set<string>(Object.keys(QUEUEABLE));
  const rpc = new RPCLink<{ idempotencyKey?: string }>({
    url: options.url,
    fetch: (request, init, _options, path) => {
      const sendWithin = (...limits: AbortSignal[]) =>
        send(request, { ...init, signal: AbortSignal.any([request.signal, ...limits]) });
      return path.join(".") === "alerts.send"
        ? whileOnline((offline) => sendWithin(AbortSignal.timeout(ALERT_TIMEOUT_MS), offline))
        : sendWithin(timeout());
    },
    headers: ({ context }) =>
      context.idempotencyKey ? { "idempotency-key": context.idempotencyKey } : {},
  });
  const signInUrl = new URL("/auth/dev/sign-in", options.url);
  let signedInAs: Promise<void> | undefined;
  let signedInId: string | undefined;
  const signIn = async (personId: string) => {
    const res = await send(signInUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ personId }),
      signal: timeout(),
    });
    // Consume the small response so the browser can release the connection immediately.
    await res.text();
    if (!res.ok) throw new Error(`Couldn't sign in as ${personId} (${res.status}).`);
  };
  const signedInCall = async (
    path: readonly string[],
    input: unknown,
    callOptions: Parameters<typeof rpc.call>[2],
  ) => {
    const personId = options.getViewerId?.();
    if (personId && personId !== signedInId) {
      signedInId = personId;
      signedInAs = signIn(personId).catch((error: unknown) => {
        signedInId = undefined; // The next call tries again.
        options.onViewerRefused?.();
        throw error;
      });
    }
    // A failed sign-in fails the call instead of sending it as whoever was signed in before.
    await signedInAs;
    try {
      return await rpc.call(path, input, callOptions);
    } catch (error) {
      if (isSignedOut(error)) options.onSignedOut?.();
      throw error;
    }
  };
  const queue = createOfflineQueue({
    storage: options.storage,
    onSent: async (changes) => {
      for (const change of changes) {
        if (change.path === "staffHub.send") finishStaffDraft(change.input);
      }
      await options.onSent?.(changes);
    },
    send: ({ key, path, input }) =>
      signedInCall(path.split("."), input, { context: { idempotencyKey: key } }),
  });
  const http: ClientLink<object> = {
    call: (path, input, callOptions) =>
      queueable.has(path.join(".")) && !(path.join(".") === "staffHub.send" && staffSessionOnly())
        ? queue.call(path.join("."), input)
        : signedInCall(path, input, { ...callOptions, context: {} }),
  };
  const client: ApiClient = createORPCClient(http);
  return { client, queue };
}

/**
 * Changes that wait in the offline queue when the server can't be reached (ADR 0003). Keep its
 * server handler safe to resend: the server
 * answers a resent Idempotency-Key from its saved result. A queued call resolves to undefined, so
 * add only procedures whose screens don't read the result; other forms keep their text with useDraft.
 * Each lists the data it changes, so sending it refreshes only the screens showing that (issue 445).
 */
const QUEUEABLE = {
  "core.setLanguage": ["core.me"],
  "attendance.take": ["attendance", "home"],
  "attendance.takeGroup": ["attendance"],
  "gradebook.setResult": ["gradebook", "assignments", "home"],
  "assignments.grade": ["assignments", "gradebook", "quizzes", "home"],
  "messaging.send": ["messaging", "home"],
  // The live connection waits for the *next* event. It must not hold up a delivered reply.
  "staffHub.send": [
    "staffHub.front",
    "staffHub.inbox",
    "staffHub.history",
    "staffHub.activity",
    "staffHub.scheduled",
  ],
} as const satisfies Partial<Record<ProcedurePath, readonly QueryScope[]>>;

/** The data a queued change to `path` alters. */
export const changedBy = (path: string): readonly QueryScope[] =>
  Object.entries(QUEUEABLE).find(([p]) => p === path)?.[1] ?? [];
