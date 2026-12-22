import { errorKind } from "@school-os/contract";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createServerClient } from "./api-client.ts";
import type { Storage } from "./offline-queue.ts";

const memory = (): Storage => {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
};

/** The server's answer when nobody is signed in, as oRPC's RPC protocol sends it. */
const unauthorized = () =>
  new Response(
    JSON.stringify({
      json: { defined: false, code: "UNAUTHORIZED", status: 401, message: "Sign in first." },
    }),
    { status: 401, headers: { "content-type": "application/json" } },
  );

afterEach(() => vi.unstubAllGlobals());

describe("server client", () => {
  it("reports an ended session for reads and queued changes, without queueing the change as offline", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(unauthorized()));
    const onSignedOut = vi.fn<() => void>();
    const { client, queue } = createServerClient({
      url: "http://school.test/rpc",
      storage: memory(),
      onSignedOut,
    });
    queue.setOwner("teacher-1");
    await expect(client.core.me()).rejects.toThrow("Sign in first.");
    await expect(client.core.setLanguage({ language: "ar" })).rejects.toThrow("Sign in first.");
    expect(onSignedOut).toHaveBeenCalledTimes(2);
  });

  it("gives up on a request the network swallows, so the change waits in the queue", async () => {
    // A blackholed connection: no answer until the request is aborted.
    vi.stubGlobal(
      "fetch",
      (_request: Request, init?: RequestInit) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const { client, queue } = createServerClient({
      url: "http://school.test/rpc",
      storage: memory(),
      timeoutMs: 10,
    });
    queue.setOwner("teacher-1");
    expect(await client.core.setLanguage({ language: "ar" })).toBeUndefined();
    expect(queue.pending()).toHaveLength(1);
  });

  describe("how long a call may take", () => {
    const alert = { template: "closure", message: "Burst pipe.", test: false } as const;
    /** A client whose server never answers, on a fake clock. `requests` counts what was sent. */
    function silentServer() {
      vi.useFakeTimers();
      // Fake timers don't reach the platform's own AbortSignal.timeout.
      const limit = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
        const controller = new AbortController();
        setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), ms);
        return controller.signal;
      });
      onTestFinished(() => {
        limit.mockRestore();
        vi.useRealTimers();
      });
      const page = new EventTarget();
      const removed = vi.spyOn(page, "removeEventListener");
      vi.stubGlobal("window", page);
      let requests = 0;
      const { client } = createServerClient({
        url: "http://school.test/rpc",
        storage: memory(),
        fetch: (_input, init) => {
          requests++;
          return new Promise((_, reject) => {
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          });
        },
      });
      return { client, page, removed, requests: () => requests };
    }
    /** How a call ended, or "waiting". */
    function outcome(call: Promise<unknown>) {
      let ended: unknown = "waiting";
      call.catch((error: unknown) => (ended = error));
      return () => ended;
    }

    it("gives an emergency alert five minutes and every other call 20 seconds", async () => {
      const { client, requests } = silentServer();
      const read = outcome(client.alerts.audience());
      const sent = outcome(client.alerts.send(alert));
      await vi.advanceTimersByTimeAsync(19_999);
      expect(read()).toBe("waiting");
      await vi.advanceTimersByTimeAsync(1);
      expect(read()).toMatchObject({ name: "TimeoutError" });
      await vi.advanceTimersByTimeAsync(5 * 60_000 - 20_001);
      expect(sent()).toBe("waiting");
      await vi.advanceTimersByTimeAsync(1);
      expect(sent()).toMatchObject({ name: "TimeoutError" });
      expect(requests()).toBe(2); // Neither was sent again.
    });

    it("ends an alert at once when the browser goes offline, without sending it again", async () => {
      const { client, page, removed, requests } = silentServer();
      const sent = outcome(client.alerts.send(alert));
      await vi.advanceTimersByTimeAsync(1000);
      page.dispatchEvent(new Event("offline"));
      await vi.advanceTimersByTimeAsync(0);
      expect(errorKind(sent())).toBe("network");
      expect(removed).toHaveBeenCalledWith("offline", expect.any(Function));
      page.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(requests()).toBe(1);
    });
  });

  it("fails the call and forgets a View as person the server won't sign in", async () => {
    // A school without the development picker: /auth/dev/sign-in isn't there.
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 404 })));
    let viewer: string | undefined = "staff-math";
    const { client } = createServerClient({
      url: "http://school.test/rpc",
      storage: memory(),
      getViewerId: () => viewer,
      onViewerRefused: () => (viewer = undefined),
    });
    await expect(client.core.me()).rejects.toThrow("Couldn't sign in as staff-math (404).");
    expect(viewer).toBeUndefined();
  });
});
