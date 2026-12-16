import { HouseIcon } from "lucide-react";
import type { ModuleManifest } from "@school-os/contract";

// Each person opens to what needs them now: one home screen per role (docs/features.md, "Home screen per role").
export const manifest = {
  id: "home",
  name: "Home",
  roles: ["parent", "student", "teacher", "admin"],
  pages: [{ path: "/", title: "Home" }],
  nav: [
    { to: "/", labelKey: "nav.home", icon: HouseIcon, helpSlug: "getting-started", sequence: "h" },
  ],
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
