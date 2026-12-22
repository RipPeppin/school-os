import { QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { createServerClient } from "./api-client.ts";
import { createQueryClient } from "./query-client.ts";

/** The error a call throws when the server answers `status`, through the app's own client. */
async function refusal(status: number): Promise<Error> {
  const { client } = createServerClient({
    url: "http://localhost/rpc",
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: async () =>
      Response.json(
        { json: { defined: false, code: `E${status}`, status, message: "" } },
        { status },
      ),
  });
  const error: unknown = await client.core.me().catch((e: unknown) => e);
  if (!(error instanceof Error)) throw new Error("The call should have failed.");
  return error;
}

/** A client with one answer on screen (`shown`) and one left from an earlier page (`left`). */
async function openPage() {
  const { queryClient, recheckAccess } = createQueryClient({
    defaultOptions: { queries: { retry: 3, retryDelay: 60_000 } },
  });
  let status = 200;
  const answer = vi.fn<() => Promise<string>>(async () => {
    if (status !== 200) throw await refusal(status);
    return "a name";
  });
  const page = new QueryObserver(queryClient, { queryKey: ["shown"], queryFn: answer });
  page.subscribe(() => {});
  await vi.waitFor(() => expect(page.getCurrentResult().data).toBe("a name"));
  queryClient.setQueryData(["left"], "another name");
  /** A change the server answers with `error`; as the optimistic ones do, it puts `left` back. */
  const change = (error: Error) =>
    queryClient
      .getMutationCache()
      .build(queryClient, {
        mutationFn: () => Promise.reject(error),
        onError: () => void queryClient.setQueryData(["left"], "another name"),
      })
      .execute(undefined)
      .catch(() => undefined);
  return {
    queryClient,
    recheckAccess,
    page,
    answer,
    change,
    answerWith: (next: number) => (status = next),
  };
}

it("drops an answer whose refetch is refused, and keeps it through an outage", async () => {
  const { queryClient, page, answerWith } = await openPage();
  answerWith(500);
  void queryClient.invalidateQueries({ queryKey: ["shown"] });
  await vi.waitFor(() => expect(page.getCurrentResult().failureCount).toBe(1));
  expect(page.getCurrentResult().data).toBe("a name");

  answerWith(403);
  await queryClient.cancelQueries();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  page.setOptions({ ...page.options, retry: false });
  await queryClient.invalidateQueries({ queryKey: ["shown"] });
  expect(page.getCurrentResult()).toMatchObject({ data: undefined, isLoadingError: true });
});

it("asks once, without retries, what is still allowed after a refused change", async () => {
  const { queryClient, page, answer, change, answerWith } = await openPage();
  answerWith(500);
  await change(await refusal(403));
  expect(queryClient.getQueryData(["left"])).toBeUndefined();
  await vi.waitFor(() => expect(page.getCurrentResult().isError).toBe(true));
  expect(answer).toHaveBeenCalledTimes(2);
  // An outage keeps what was shown; the page decides whether to show it.
  expect(page.getCurrentResult().data).toBe("a name");
});

it("leaves everything alone when a change fails for another reason", async () => {
  const { queryClient, answer, change } = await openPage();
  for (const status of [401, 409, 500]) await change(await refusal(status));
  await change(new TypeError("Failed to fetch"));
  expect(queryClient.getQueryData(["left"])).toBe("another name");
  expect(answer).toHaveBeenCalledTimes(1);
});

/** As the app names them: the procedure, then its input. */
const key = (path: string[], input: object) => [path, { input, type: "query" }];
const roster = (sectionId: string) => key(["core", "roster"], { sectionId });

it("rechecks when a class page is refused from the start, once until a class is learned of", async () => {
  const { queryClient, answer } = await openPage();
  const forbidden = await refusal(403);
  /** Loads a class's roster, as opening the class does. */
  const load = (sectionId: string) =>
    queryClient.fetchQuery({ queryKey: roster(sectionId), queryFn: async () => ["a name"] });
  /** Opens class "a"'s pages, all refused, and says how many rechecks that set off. */
  const visit = async () => {
    const before = answer.mock.calls.length;
    for (const path of ["sectionToday", "register"])
      await queryClient
        .fetchQuery({
          queryKey: key(["attendance", path], { sectionId: "a" }),
          queryFn: () => Promise.reject(forbidden),
          retry: false,
        })
        .catch(() => undefined);
    await new Promise((next) => setTimeout(next, 20));
    return answer.mock.calls.length - before;
  };
  // Nothing says the class was ever theirs; another class doesn't either.
  await load("b");
  expect(await visit()).toBe(0);

  // They had it open a moment ago, twice: its names go, and with them the reason to ask again.
  for (let times = 0; times < 2; times++) {
    await load("a");
    expect(await visit()).toBeGreaterThan(0);
    expect(queryClient.getQueryData(roster("a"))).toBeUndefined();
    expect(await visit()).toBe(0);
  }

  // Never allowed, in a class that stays open: the first visit rechecks, and no other.
  const open = new QueryObserver(queryClient, {
    queryKey: roster("a"),
    queryFn: async () => ["a name"],
  });
  open.subscribe(() => {});
  await vi.waitFor(() => expect(open.getCurrentResult().isSuccess).toBe(true));
  expect(await visit()).toBeGreaterThan(0);
  expect([await visit(), await visit(), await visit()]).toEqual([0, 0, 0]);
  expect(open.getCurrentResult().data).toEqual(["a name"]);
});

it("starts no recheck from a recheck's own refusals", async () => {
  const { recheckAccess, page, answer, answerWith } = await openPage();
  answerWith(403);
  await Promise.all([recheckAccess(), recheckAccess(), recheckAccess()]);
  // Refused once, it holds nothing more to ask about.
  expect(answer).toHaveBeenCalledTimes(2);
  await new Promise((next) => setTimeout(next, 20));
  expect(answer).toHaveBeenCalledTimes(2);
  expect(page.getCurrentResult().data).toBeUndefined();
});

it("closes a class it can't confirm, and doesn't wait for a static query", async () => {
  const { queryClient, recheckAccess } = await openPage();
  const outage = await refusal(500);
  let down = false;
  const open = new QueryObserver(queryClient, {
    queryKey: roster("a"),
    queryFn: () => (down ? Promise.reject(outage) : Promise.resolve(["a name"])),
  });
  let polls = 0;
  const poll = new QueryObserver(queryClient, {
    queryKey: ["poll"],
    queryFn: () => (polls++ ? new Promise<string>(() => {}) : Promise.resolve("quiet")),
    staleTime: "static",
  });
  open.subscribe(() => {});
  poll.subscribe(() => {});
  await vi.waitFor(() => expect([open.getCurrentResult().data, polls]).toEqual([["a name"], 1]));
  down = true;
  await recheckAccess();
  expect(open.getCurrentResult()).toMatchObject({ data: undefined, isLoadingError: true });
  expect(polls).toBe(1);
});

it("runs one recheck at a time, and one more for all those asked for meanwhile", async () => {
  const { recheckAccess, answer } = await openPage();
  await Promise.all([recheckAccess(), recheckAccess(), recheckAccess()]);
  expect(answer).toHaveBeenCalledTimes(3);
});
