import { KanbanIcon } from "lucide-react";
import type { ModuleManifest } from "@school-os/contract";

// Staff only: parents and students never load this module (issue #31).
export const manifest = {
  id: "projects",
  name: "Projects",
  roles: ["teacher", "admin"],
  pages: [{ path: "/projects", title: "Projects" }],
  nav: [{ to: "/projects", labelKey: "nav.projects", icon: KanbanIcon, helpSlug: "projects" }],
  permissions: ["projects.read", "projects.write"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
