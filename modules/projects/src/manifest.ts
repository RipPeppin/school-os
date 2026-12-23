import { eventKindIcon } from "@school-os/ui/lib/icons";
import type { ModuleManifest } from "@school-os/contract";

// Staff only: parents and students never load this module (issue #31).
export const manifest = {
  id: "projects",
  name: "Projects",
  roles: ["teacher", "admin"],
  pages: [{ path: "/projects" }],
  nav: [
    {
      to: "/projects",
      labelKey: "nav.projects",
      hintKey: "navHint.projects",
      icon: eventKindIcon.project,
      helpSlug: "projects",
    },
  ],
  commands: [],
  records: { project: "palette.projects" },
  permissions: ["projects.read", "projects.write"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
