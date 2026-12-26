// @vitest-environment happy-dom
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { PersonId } from "@school-os/contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { useAct, useSend, useTopicState } from "./hooks.ts";

// A school that answers every change at once. The pages are read only from the cache.
const write = (name: string) => ({
  mutationKey: () => [name],
  mutationOptions: (options: object) => ({
    ...options,
    mutationKey: [name],
    mutationFn: async () => ({}),
  }),
});
const read = (name: string) => ({ key: () => [name], queryKey: () => [name] });
const api = {
  core: { me: read("me") },
  staffHub: {
    act: write("act"),
    state: write("state"),
    send: write("send"),
    history: read("history"),
    inbox: read("inbox"),
    activity: read("activity"),
  },
};
vi.mock("@school-os/contract/react", async (original) => ({
  ...(await original<typeof import("@school-os/contract/react")>()),
  useApi: () => api,
}));

setFlagsFromString("--expose-gc");
const collectGarbage: unknown = runInNewContext("gc");

it.each(["message", "topic", "send"] as const)(
  "lets go of a conversation's earlier pages once every %s change is answered (issue 896)",
  async (kind) => {
    // A finished change keeps its page for the library's gcTime, which is not what this counts.
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 } } });
    const page = () => client.getQueryData<object>(["history"]) ?? {};
    client.setQueryData(["history"], {
      topic: { id: "topic-1", personalPin: false },
      messages: [{ id: "message-1", pinned: false }],
    });

    const change = { run: async (_on: boolean): Promise<unknown> => undefined };
    function Hooks() {
      const act = useAct();
      const state = useTopicState();
      const send = useSend("draft");
      change.run = (on) => {
        if (kind === "message")
          return act.mutateAsync({ messageId: "message-1", action: { kind: "pin", pinned: on } });
        if (kind === "topic")
          return state.mutateAsync({ topicId: "topic-1", action: { kind: "pin", active: on } });
        return send.mutateAsync({
          clientId: crypto.randomUUID(),
          senderId: PersonId.parse("staff-math"),
          target: { kind: "topic", topicId: "topic-1", audience: "team" },
          body: "Hello",
          files: [],
          quote: null,
          mentions: [],
          everyone: false,
          poll: null,
          silent: false,
          scheduledAt: null,
        });
      };
      return null;
    }
    renderToString(
      <QueryClientProvider client={client}>
        <Hooks />
      </QueryClientProvider>,
    );

    const pages = [new WeakRef(page())];
    for (let turn = 0; turn < 50; turn++) {
      await change.run(turn % 2 === 0);
      if (pages.at(-1)?.deref() !== page()) pages.push(new WeakRef(page()));
    }
    expect(pages).toHaveLength(51);
    await new Promise((resolve) => setTimeout(resolve, 20));
    if (typeof collectGarbage === "function") collectGarbage();
    // The page on screen, and at most the last change still held by its hook.
    expect(pages.filter((ref) => ref.deref()).length).toBeLessThanOrEqual(3);
  },
);
