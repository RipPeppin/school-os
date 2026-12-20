import { HouseIcon, NewspaperIcon } from "lucide-react";
import type { ModuleManifest } from "@school-os/contract";

// Each person opens to what needs them now: one home screen per role (docs/features.md, "Home screen per role").
export const manifest = {
  id: "home",
  name: "Home",
  roles: ["parent", "student", "teacher", "admin"],
  pages: [
    { path: "/", title: "Home" },
    { path: "/memo", title: "Weekly memo" },
  ],
  nav: [
    { to: "/", labelKey: "nav.home", icon: HouseIcon, helpSlug: "getting-started", sequence: "h" },
    { to: "/memo", labelKey: "nav.memo", icon: NewspaperIcon, helpSlug: "weekly-memo" },
  ],
  commands: [],
  records: { note: "palette.notes", announcement: "palette.announcements" },
  permissions: [
    "sections.read.own",
    "grades.read.own",
    "assignments.read.own",
    "attendance.read.own",
    "messages.read.own",
    "announcements.read",
    "calendar.read.own",
  ],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
