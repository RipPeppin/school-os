// Runs in the demo's frame before the app does: points the app at the server in the visitor's
// browser and at the fake school's day. The app itself is apps/web, unchanged.
import { moveClock } from "./clock.ts";
import { VIEWER_KEY } from "./host.ts";
import type { DemoHost } from "./protocol.ts";

/** The server's own paths (apps/server/src/main.ts); everything else is a file of the demo. */
const SERVER_PATH = /^\/(rpc|api|auth|files|classroom|sign-in-methods)(\/|$)/;
const NO_BODY = new Set([204, 205, 304]);

export async function openApp(host: DemoHost) {
  moveClock(host.clockOffset);
  // The frame can't stream events from the worker; Staff Hub then asks for news itself.
  Reflect.deleteProperty(globalThis, "EventSource");

  const download = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const { origin, pathname, search } = new URL(request.url);
    if (origin !== location.origin || !SERVER_PATH.test(pathname)) return download(request);
    if (pathname === "/files" && request.method === "POST") {
      host.uploadRefused();
      return Response.json({ message: "Uploads are off in the demo." }, { status: 403 });
    }
    const { signal } = request;
    signal.throwIfAborted();
    const body = ["GET", "HEAD"].includes(request.method) ? undefined : await request.arrayBuffer();
    const answer = await Promise.race([
      host.call({
        method: request.method,
        path: `${pathname}${search}`,
        headers: [...request.headers],
        body,
      }),
      new Promise<never>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      }),
    ]);
    return new Response(NO_BODY.has(answer.status) ? null : answer.body, {
      status: answer.status,
      headers: answer.headers,
    });
  };

  // Tell the page around the frame about each move, so its address can follow.
  for (const move of ["pushState", "replaceState"] as const) {
    const original = history[move].bind(history);
    history[move] = (...args) => {
      original(...args);
      host.moved();
    };
  }
  globalThis.addEventListener("popstate", () => host.moved());

  // The tabs share one server and so one signed-in person. When another tab changes who that is, this
  // one opens again as them, instead of showing one person's screen with another's data.
  globalThis.addEventListener("storage", ({ key, newValue }) => {
    if (key === VIEWER_KEY && newValue) location.replace("/");
  });

  await import("@school-os/web/main.tsx");
}
