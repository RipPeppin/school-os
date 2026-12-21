import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { FRESH_FOR, refresh, refreshConfirmed, setFreshness } from "./freshness.ts";
import type { ApiClient } from "./index.ts";

// Keys as the app makes them; the client is never called.
const api = createTanstackQueryUtils(
  createORPCClient<ApiClient>(new RPCLink({ url: "http://localhost/rpc" })),
);
const keys = {
  home: api.home.teacher.queryKey(),
  sections: api.core.sections.queryKey({ input: {} }),
  attendance: api.attendance.sectionToday.queryKey({ input: { sectionId: "s1" } }),
  messages: api.messaging.threads.queryKey(),
};

it("gives home screens, settled and changing data their own freshness (issue 445)", () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: FRESH_FOR.changing } },
  });
  setFreshness(queryClient);
  const staleTime = (key: readonly unknown[]) =>
    queryClient.defaultQueryOptions({ queryKey: key }).staleTime;
  expect(staleTime(keys.home)).toBe(FRESH_FOR.live);
  expect(staleTime(keys.sections)).toBe(FRESH_FOR.settled);
  expect(staleTime(keys.attendance)).toBe(FRESH_FOR.changing);
});

it("refreshes only the queries under the changed scopes", async () => {
  const queryClient = new QueryClient();
  for (const key of Object.values(keys)) queryClient.setQueryData([...key], 1);
  await refresh(queryClient, ["attendance", "home"]);
  const stale = Object.entries(keys)
    .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
    .map(([name]) => name);
  expect(stale).toEqual(["home", "attendance"]);
});

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * The lunch printout's refresh: settings and menus come back, the menus show a new week, and that
 * week's list starts loading. `menusFirst` sets which of settings and menus answers first.
 */
async function lunchRefresh({
  menusFirst,
  deadlineMs,
}: {
  menusFirst: boolean;
  deadlineMs: number;
}) {
  const queryClient = new QueryClient();
  const watch = (queryKey: readonly unknown[], queryFn: () => Promise<number>) =>
    new QueryObserver(queryClient, { queryKey: [...queryKey], queryFn }).subscribe(() => {});
  const newWeek = () =>
    watch(api.lunch.list.queryKey({ input: { startsOn: "2026-12-21" } }), async () => {
      await wait(60);
      return 1;
    });
  let refreshed = false;
  watch(api.core.me.queryKey(), async () => {
    await wait(menusFirst ? 40 : 10);
    return 1;
  });
  watch(api.lunch.menus.queryKey(), async () => {
    await wait(menusFirst ? 10 : 40);
    if (refreshed) newWeek();
    return 1;
  });
  await wait(80);
  refreshed = true;
  return refreshConfirmed(queryClient, ["core.me", "lunch"], Date.now() + deadlineMs);
}

it("waits for a new week's list the refresh found, whichever answer comes first (issue 672)", async () => {
  expect(await lunchRefresh({ menusFirst: true, deadlineMs: 1_000 })).toBe(true);
  expect(await lunchRefresh({ menusFirst: false, deadlineMs: 1_000 })).toBe(true);
});

it("is false when that list is still loading at the deadline (issue 672)", async () => {
  expect(await lunchRefresh({ menusFirst: true, deadlineMs: 30 })).toBe(false);
});
