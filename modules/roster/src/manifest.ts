import { UsersIcon } from "lucide-react";
import type { ModuleManifest } from "@school-os/contract";

export const manifest = {
  id: "roster",
  name: "My classes",
  roles: ["teacher"],
  pages: [
    { path: "/classes", title: "My classes" },
    { path: "/classes/$classId/people", title: "People" },
  ],
  nav: [{ to: "/classes", labelKey: "nav.classes", icon: UsersIcon, helpSlug: "take-attendance" }],
  permissions: ["classes.read.own", "roster.read.own"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
