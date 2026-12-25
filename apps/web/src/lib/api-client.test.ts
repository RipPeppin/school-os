import { afterEach, describe, expect, it, vi } from "vitest";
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
