import type { ModuleManifest } from "@school-os/contract";

export const manifest = {
  id: "messages",
  name: "Inbox",
  roles: ["teacher"],
  pages: [{ path: "/inbox", title: "Inbox" }],
  permissions: ["messages.read.own", "messages.send.class"],
  events: { sends: ["message.sent"], receives: [] },
} as const satisfies ModuleManifest;
