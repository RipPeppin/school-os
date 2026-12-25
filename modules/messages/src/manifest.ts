import { MessageSquareIcon, PencilIcon } from "lucide-react";
import { hasRole, holds } from "@school-os/contract";
import type { ModuleManifest, Person } from "@school-os/contract";

// Billing staff handle money only (#26).
// A teacher or parent with a staff role as well keeps their own conversations.
const messages = (p: Person) =>
  hasRole(p, "teacher") || hasRole(p, "parent") || holds(p, "startConversations");

export const manifest = {
  id: "messages",
  name: "Messages",
  // Students have no messages yet, as in the WIP.
  roles: ["parent", "teacher", "admin"],
  pages: [{ path: "/inbox" }],
  nav: [
    {
      to: "/inbox",
      labelKey: "nav.messages",
      hintKey: "navHint.messages",
      icon: MessageSquareIcon,
      helpSlug: "messages",
      sequence: "m",
      visible: messages,
      badge: "unread-messages",
    },
  ],
  commands: [
    {
      kind: "navigate",
      to: "/inbox?compose=true",
      labelKey: "messages.compose",
      keywordsKey: "palette.command.composeKeywords",
      icon: PencilIcon,
      visible: messages,
    },
  ],
  records: { thread: "palette.conversations" },
  permissions: ["messages.read.own", "messages.send.class"],
  events: { sends: ["message.sent"], receives: [] },
} as const satisfies ModuleManifest;
