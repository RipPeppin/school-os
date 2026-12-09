import type { ModuleManifest } from "@school-os/contract";

export const manifest = {
  id: "dashboard",
  name: "Dashboard",
  roles: ["teacher", "admin"],
  pages: [{ path: "/", title: "Dashboard" }],
  permissions: ["classes.read.own", "agenda.read.own"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
