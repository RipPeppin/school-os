// The demo's server: apps/server on PostgreSQL (PGlite), in a worker of the visitor's own browser.
// One tab runs it. Other tabs pass their calls to that one, and one of them takes over when it closes.
import data from "../.data/data.json";
import postgresUrl from "../.data/postgres.bin?url";
import postgresFilesUrl from "../.data/postgres-files.bin?url";
import schoolUrl from "../.data/school.bin?url";
import { DEMO_START, moveClock } from "./clock.ts";
import type { Answer, Call, FromWorker, ToWorker } from "./protocol.ts";
import { keepCookies } from "./server/cookies.ts";
import { installNodeGlobals } from "./server/globals.ts";
import { forget, load, save } from "./storage.ts";

/** How long after a call its changes are saved. Saving pauses the server for about 0.2 s. */
const SAVE_AFTER_MS = 400;

type BetweenTabs =
  | { kind: "hello" }
  | { kind: "serving"; clockOffset: number }
  | { kind: "call"; call: Call }
  | { kind: "answer"; answer: Answer }
  | { kind: "startOver" }
  | { kind: "reload" };

const tabs = new BroadcastChannel("school-os-demo");
const tellTabs = (message: BetweenTabs) => tabs.postMessage(message);
const tellPage = (message: FromWorker) => globalThis.postMessage(message);

/** This tab's calls still without an answer, sent again if another tab takes over the server. */
const waiting = new Map<string, Call>();
type Serving = {
  clockOffset: number;
  answer: (call: Call) => Promise<void>;
  startOver: () => void;
};
let serving: Serving | undefined;

function deliver(answer: Answer) {
  if (waiting.delete(answer.id)) tellPage({ kind: "answer", answer });
  else tellTabs({ kind: "answer", answer });
}

globalThis.addEventListener("message", ({ data: message }: MessageEvent<ToWorker>) => {
  switch (message.kind) {
    case "call":
      waiting.set(message.call.id, message.call);
      if (serving) void serving.answer(message.call);
      else tellTabs(message);
      return;
    case "startOver":
      if (serving) serving.startOver();
      else tellTabs(message);
      return;
  }
});

tabs.addEventListener("message", ({ data: message }: MessageEvent<BetweenTabs>) => {
  switch (message.kind) {
    case "hello":
      if (serving) tellTabs({ kind: "serving", clockOffset: serving.clockOffset });
      return;
    case "serving":
      tellPage({ kind: "ready", clockOffset: message.clockOffset });
      for (const call of waiting.values()) tellTabs({ kind: "call", call });
      return;
    case "call":
      void serving?.answer(message.call);
      return;
    case "answer":
      if (waiting.delete(message.answer.id)) tellPage(message);
      return;
    case "startOver":
      serving?.startOver();
      return;
    case "reload":
      tellPage(message);
      return;
  }
});

/** Downloads the gzipped files, telling the page how far it is. */
async function download(urls: string[]) {
  let received = 0;
  return Promise.all(
    urls.map(async (url) => {
      const response = await fetch(url);
      if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}).`);
      const counted = response.body.pipeThrough(
        new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
          transform(chunk, out) {
            received += chunk.length;
            tellPage({
              kind: "progress",
              percent: Math.min(100, Math.round((100 * received) / data.total)),
            });
            out.enqueue(chunk);
          },
        }),
      );
      return new Response(counted.pipeThrough(new DecompressionStream("gzip"))).blob();
    }),
  );
}

async function serve(): Promise<Serving> {
  const saved = await load();
  const [postgres, postgresFiles, fresh] = await download([
    postgresUrl,
    postgresFilesUrl,
    ...(saved ? [] : [schoolUrl]),
  ]);
  const school = saved?.school ?? fresh;
  if (!postgres || !postgresFiles || !school) throw new Error("The demo's files are missing.");

  // The clock picks up where the visitor left, so nothing they did lies in the future.
  const clockOffset = (saved?.now ?? DEMO_START) - Date.now();
  moveClock(clockOffset);
  installNodeGlobals();
  const { cookies } = keepCookies(saved?.cookies ?? []);
  const { startServer } = await import("./server/start.ts");
  const server = await startServer({
    school,
    postgres: await postgres.arrayBuffer(),
    postgresFiles,
  });

  let position: string | undefined;
  let saving: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  const keep = async () => {
    const taken = await server.snapshot(position);
    saving = undefined;
    if (!taken || over) return;
    ({ position } = taken);
    await save({ school: taken.file, cookies: cookies(), now: Date.now() });
  };

  // A call can arrive twice: when it was sent, and again when this tab said it is serving.
  const seen = new Set<string>();
  return {
    clockOffset,
    async answer(call) {
      if (seen.has(call.id)) return;
      seen.add(call.id);
      deliver(await server.answer(call));
      saving ??= setTimeout(() => void keep(), SAVE_AFTER_MS);
    },
    startOver() {
      over = true;
      void forget()
        .catch(() => {})
        .then(() => {
          tellTabs({ kind: "reload" });
          tellPage({ kind: "reload" });
        });
    },
  };
}

tellTabs({ kind: "hello" });
// Held for as long as this tab is open, so only one tab ever writes the saved school.
void navigator.locks.request("school-os-demo", async () => {
  try {
    serving = await serve();
  } catch {
    tellPage({ kind: "failed" });
    return;
  }
  tellPage({ kind: "ready", clockOffset: serving.clockOffset });
  tellTabs({ kind: "serving", clockOffset: serving.clockOffset });
  for (const call of waiting.values()) void serving.answer(call);
  await new Promise(() => {});
});
