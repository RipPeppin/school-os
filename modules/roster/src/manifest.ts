import type { ModuleManifest } from "@school-os/contract";

export const manifest = {
  id: "roster",
  name: "My classes",
  roles: ["teacher"],
  pages: [
    { path: "/classes", title: "My classes" },
    { path: "/classes/$classId", title: "Class roster" },
  ],
  permissions: ["classes.read.own", "roster.read.own"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
