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
  const queryClient = createQueryClient({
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
  return { queryClient, page, answer, change, answerWith: (next: number) => (status = next) };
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
