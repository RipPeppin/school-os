import type { ModuleManifest } from "@school-os/contract";

export const manifest = {
  id: "calendar",
  name: "Calendar",
  roles: ["teacher"],
  pages: [{ path: "/calendar", title: "Calendar" }],
  permissions: ["classes.read.own", "calendar.read.own", "calendar.write.personal"],
  // Other modules add events (ADR 0005); none are wired as events yet, the fake data stands in.
  events: { sends: [], receives: ["assignment.created", "assignment.due-changed"] },
} as const satisfies ModuleManifest;
