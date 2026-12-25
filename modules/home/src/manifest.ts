import { HouseIcon, NewspaperIcon } from "lucide-react";
import { lazy } from "react";
import type { ModuleManifest } from "@school-os/contract";

// Each person opens to what needs them now: one home screen per role (docs/features.md, "Home screen per role").
export const manifest = {
  id: "home",
  name: "Home",
  roles: ["parent", "student", "teacher", "admin"],
  pages: [{ path: "/" }, { path: "/memo" }],
  nav: [
    {
      to: "/",
      labelKey: "nav.home",
      hintKey: "navHint.home",
      icon: HouseIcon,
      helpSlug: "getting-started",
      sequence: "h",
    },
    {
      to: "/memo",
      labelKey: "nav.memo",
      hintKey: "navHint.memo",
      icon: NewspaperIcon,
      helpSlug: "weekly-memo",
    },
  ],
  widgets: [
    {
      id: "home.needsYou",
      titleKey: "home.needs.title",
      roles: ["teacher"],
      homes: ["teacher"],
      width: "wide",
      defaultOrder: 20,
      defaultShown: true,
      component: lazy(() => import("./widgets/teacher-needs.tsx")),
    },
    {
      id: "home.news",
      titleKey: "home.announcements",
      roles: ["teacher"],
      homes: ["teacher"],
      width: "narrow",
      defaultOrder: 30,
      defaultShown: true,
      component: lazy(() => import("./widgets/school-news.tsx")),
    },
    {
      id: "home.links",
      titleKey: "home.links.title",
      roles: ["teacher"],
      homes: ["teacher"],
      width: "narrow",
      defaultOrder: 40,
      defaultShown: true,
      component: lazy(() =>
        import("./widgets/staff-links.tsx").then((m) => ({ default: m.StaffLinks })),
      ),
    },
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
