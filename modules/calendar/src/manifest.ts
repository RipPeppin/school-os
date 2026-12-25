import { CalendarClockIcon, CalendarIcon, PlusIcon } from "lucide-react";
import { hasRole, type ModuleCommand, type ModuleManifest } from "@school-os/contract";

/** The calendar screen offers this while it is open. */
export const newEventCommand = {
  kind: "action",
  id: "calendar.newEvent",
  labelKey: "calendar.newEvent.button",
  keywordsKey: "palette.command.newEventKeywords",
  icon: PlusIcon,
} as const satisfies ModuleCommand;

export const manifest = {
  id: "calendar",
  name: "Calendar",
  // Everyone: families see their children's classes and school events (docs/privacy.md).
  roles: ["parent", "student", "teacher", "admin"],
  pages: [{ path: "/calendar" }, { path: "/conferences" }],
  nav: [
    {
      to: "/calendar",
      labelKey: "nav.calendar",
      hintKey: "navHint.calendar",
      icon: CalendarIcon,
      helpSlug: "add-to-your-calendar",
      sequence: "l",
    },
    {
      to: "/conferences",
      labelKey: "nav.conferences",
      hintKey: "navHint.conferences",
      icon: CalendarClockIcon,
      helpSlug: "book-a-conference",
      // Teachers offer times and parents book them (issue 205).
      visible: (p) => hasRole(p, "teacher") || hasRole(p, "parent"),
    },
  ],
  commands: [newEventCommand],
  records: { event: "palette.events" },
  permissions: ["classes.read.own", "calendar.read.own", "calendar.write.personal"],
  // Other modules add events (ADR 0005); none are wired as events yet, the fake data stands in.
  events: { sends: [], receives: ["assignment.created", "assignment.due-changed"] },
} as const satisfies ModuleManifest;
