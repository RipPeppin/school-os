import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionEnded, setQueueOwner, signOut, startOfflineQueue } from "./device.ts";
import { createOfflineQueue, type Storage } from "./offline-queue.ts";

const memory = (): Storage => {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
};

/** A device with teacher-1 signed in, one unsent change and one cached answer. */
async function signedInDevice() {
  vi.useFakeTimers({ toFake: ["setInterval"] });
  vi.stubGlobal("addEventListener", vi.fn<() => void>()); // Node has no window events.
  const queue = createOfflineQueue({
    storage: memory(),
    send: () => Promise.reject(new TypeError("Failed to fetch")),
  });
  startOfflineQueue(queue);
  setQueueOwner("teacher-1");
  await queue.call("attendance.take", "register");
  const queryClient = new QueryClient();
  queryClient.setQueryData(["roster"], ["a student's name"]);
  return { queue, queryClient };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("this device", () => {
  it("drops cached personal data when the session ends, and keeps the unsent change", async () => {
    const { queue, queryClient } = await signedInDevice();
    sessionEnded(queryClient);
    expect(queryClient.getQueryData(["roster"])).toBeUndefined();
    expect(queue.pending()).toHaveLength(1);
    // On the sign-in screen, further 401s change nothing.
    queryClient.setQueryData(["sign-in"], "kept");
    sessionEnded(queryClient);
    expect(queryClient.getQueryData(["sign-in"])).toBe("kept");
  });

  it("warns instead of signing out when the server can't be reached, and keeps everything", async () => {
    const { queue, queryClient } = await signedInDevice();
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    const assign = vi.fn<(url: string) => void>();
    vi.stubGlobal("location", { assign });
    expect(await signOut(queryClient)).toBe(false);
    expect(assign).not.toHaveBeenCalled();
    expect(queue.pending()).toHaveLength(1);
  });

  it("wipes the person's unsent changes and cached data once the server ends the session", async () => {
    const { queue, queryClient } = await signedInDevice();
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 200 })));
    const assign = vi.fn<(url: string) => void>();
    vi.stubGlobal("location", { assign });
    expect(await signOut(queryClient)).toBe(true);
    expect(assign).toHaveBeenCalledWith("/");
    expect(queue.pending()).toEqual([]);
    expect(queryClient.getQueryData(["roster"])).toBeUndefined();
  });
});
