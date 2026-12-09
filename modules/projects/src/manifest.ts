import type { ModuleManifest } from "@school-os/contract";

// Staff only: parents and students never load this module (issue #31).
export const manifest = {
  id: "projects",
  name: "Projects",
  roles: ["teacher", "admin"],
  pages: [
    { path: "/projects", title: "Projects" },
    { path: "/projects/$boardId", title: "Board" },
  ],
  permissions: ["projects.read", "projects.write", "people.read.staff"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
