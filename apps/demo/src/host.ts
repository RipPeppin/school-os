import type { Answer, DemoHost, FromWorker, ToWorker } from "./protocol.ts";

declare global {
  interface Window {
    /** The app in the frame reaches the demo through this. */
    schoolOsDemo?: DemoHost;
  }
}

/** Marks the frame's address, which also keeps it different from the page's own: browsers refuse a page that frames itself. */
export const FRAME_PARAM = "demo-frame";
/** Where the app remembers the person it was told to view as (apps/web/src/core/hooks.ts). */
export const VIEWER_KEY = "view-as";

/** The fake people behind the four roles (DEMO in packages/fake-data, which only the server imports). */
export const ROLES = [
  { id: "staff-math", role: "teacher" },
  { id: "guardian-demo-1", role: "parent" },
  { id: "student-demo-7", role: "student" },
  { id: "staff-principal", role: "principal" },
] as const;

export type Stage = { kind: "loading"; percent: number } | { kind: "ready" } | { kind: "failed" };
export type Host = ReturnType<typeof startHost>;

export const storedViewer = () => {
  try {
    return localStorage.getItem(VIEWER_KEY) ?? undefined;
  } catch {
    return undefined;
  }
};

/** Starts the worker and gives the demo's page what it shows: the stage it is at and its notices. */
export function startHost() {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const tell = (message: ToWorker) => worker.postMessage(message);
  const calls = new Map<string, (answer: Answer) => void>();
  let stage: Stage = { kind: "loading", percent: 0 };
  const watchers = new Set<() => void>();
  const show = (next: Stage) => {
    // Once the app is open it stays open, whatever another tab reports.
    if (stage.kind === "ready") return;
    stage = next;
    for (const watcher of watchers) watcher();
  };
  let listeners: { moved: () => void; uploadRefused: () => void } | undefined;

  worker.addEventListener("error", () => show({ kind: "failed" }));
  worker.addEventListener("message", ({ data: message }: MessageEvent<FromWorker>) => {
    switch (message.kind) {
      case "progress":
        show({ kind: "loading", percent: message.percent });
        return;
      case "ready":
        window.schoolOsDemo ??= {
          clockOffset: message.clockOffset,
          call: (call) =>
            new Promise((resolve) => {
              const id = crypto.randomUUID();
              calls.set(id, resolve);
              tell({ kind: "call", call: { ...call, id } });
            }),
          moved: () => listeners?.moved(),
          uploadRefused: () => listeners?.uploadRefused(),
        };
        show({ kind: "ready" });
        return;
      case "answer":
        calls.get(message.answer.id)?.(message.answer);
        calls.delete(message.answer.id);
        return;
      case "failed":
        show({ kind: "failed" });
        return;
      case "reload":
        // The app's own notes (drafts, unsent changes, the person) belong to the school that is gone.
        for (const key of Object.keys(localStorage))
          if (key !== "theme" && key !== "language") localStorage.removeItem(key);
        sessionStorage.clear();
        location.replace("/");
        return;
    }
  });

  return {
    /** Hears from the app in the frame. */
    listen: (next: NonNullable<typeof listeners>) => {
      listeners = next;
    },
    startOver: () => tell({ kind: "startOver" }),
    stage: () => stage,
    subscribe: (watcher: () => void) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
  };
}
