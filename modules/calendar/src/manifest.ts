import { CalendarIcon } from "lucide-react";
import type { ModuleManifest } from "@school-os/contract";

export const manifest = {
  id: "calendar",
  name: "Calendar",
  // Everyone: families see their children's classes and school events (docs/privacy.md).
  roles: ["parent", "student", "teacher", "admin"],
  pages: [{ path: "/calendar", title: "Calendar" }],
  nav: [
    {
      to: "/calendar",
      labelKey: "nav.calendar",
      icon: CalendarIcon,
      helpSlug: "add-to-your-calendar",
    },
  ],
  permissions: ["classes.read.own", "calendar.read.own", "calendar.write.personal"],
  // Other modules add events (ADR 0005); none are wired as events yet, the fake data stands in.
  events: { sends: [], receives: ["assignment.created", "assignment.due-changed"] },
} as const satisfies ModuleManifest;
