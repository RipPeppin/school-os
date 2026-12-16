import { CalendarClockIcon, CalendarIcon } from "lucide-react";
import { hasRole, type ModuleManifest } from "@school-os/contract";

export const manifest = {
  id: "calendar",
  name: "Calendar",
  // Everyone: families see their children's classes and school events (docs/privacy.md).
  roles: ["parent", "student", "teacher", "admin"],
  pages: [
    { path: "/calendar", title: "Calendar" },
    { path: "/conferences", title: "Conferences" },
  ],
  nav: [
    {
      to: "/calendar",
      labelKey: "nav.calendar",
      icon: CalendarIcon,
      helpSlug: "add-to-your-calendar",
      sequence: "l",
    },
    {
      to: "/conferences",
      labelKey: "nav.conferences",
      icon: CalendarClockIcon,
      helpSlug: "book-a-conference",
      // Teachers offer times and parents book them (issue 205).
      visible: (p) => hasRole(p, "teacher") || hasRole(p, "parent"),
    },
  ],
  permissions: ["classes.read.own", "calendar.read.own", "calendar.write.personal"],
  // Other modules add events (ADR 0005); none are wired as events yet, the fake data stands in.
  events: { sends: [], receives: ["assignment.created", "assignment.due-changed"] },
} as const satisfies ModuleManifest;
