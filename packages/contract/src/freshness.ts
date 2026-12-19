import { generateOperationKey } from "@orpc/tanstack-query";
import type { QueryClient } from "@tanstack/react-query";
import type { Contract, ProcedurePath } from "./index.ts";

/** How long data stays fresh before a screen showing it asks the server again (issue 445). */
export const FRESH_FOR = {
  /** Home screens: asked again each time one opens, while the last answer shows. */
  live: 0,
  /** Attendance, results, work and messages, which change all through the school day. The default. */
  changing: 30_000,
  /** Who the person is, classes, rosters and settings, which change a few times a term. */
  settled: 10 * 60_000,
} as const;

/** A procedure, or a whole module's procedures. */
export type QueryScope = ProcedurePath | keyof Contract;

const SETTLED: readonly QueryScope[] = [
  "core.me",
  "core.sections",
  "core.roster",
  "core.teachers",
  "core.permissions",
  "calendar.sections",
  "calendar.feedSettings",
];

/** The query key prefix every query under `scope` shares. */
const scopeKey = (scope: QueryScope) => generateOperationKey(scope.split("."));

/** Gives home screens and settled data their freshness; everything else keeps the client's default. */
export function setFreshness(queryClient: QueryClient) {
  queryClient.setQueryDefaults(scopeKey("home"), { staleTime: FRESH_FOR.live });
  for (const scope of SETTLED)
    queryClient.setQueryDefaults(scopeKey(scope), { staleTime: FRESH_FOR.settled });
}

/** Marks the queries under these scopes stale and refetches the ones on screen. */
export const refresh = (queryClient: QueryClient, scopes: readonly QueryScope[]) =>
  Promise.all(scopes.map((s) => queryClient.invalidateQueries({ queryKey: scopeKey(s) })));

/**
 * Refreshes like `refresh`, then says whether every query on screen under these scopes came
 * back from the server since: none paused offline, failed or left from before. A printout is
 * prepared only on `true` (issue 672).
 */
export async function refreshConfirmed(
  queryClient: QueryClient,
  scopes: readonly QueryScope[],
  waitMs = 8_000,
) {
  const asked = Date.now();
  await refresh(queryClient, scopes).catch(() => undefined);
  const onScreen = () =>
    scopes.flatMap((s) =>
      queryClient.getQueryCache().findAll({ queryKey: scopeKey(s), type: "active" }),
    );
  // What the refresh brought may start more queries, such as a new week's list: wait for them.
  for (
    let waited = 0;
    onScreen().some((q) => q.state.fetchStatus === "fetching") && waited < waitMs;
    waited += 50
  )
    await new Promise((next) => setTimeout(next, 50));
  return onScreen().every(
    ({ state }) =>
      state.status === "success" && state.fetchStatus === "idle" && state.dataUpdatedAt >= asked,
  );
}
