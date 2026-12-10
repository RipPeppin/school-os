import type { ModuleManifest } from "@school-os/contract";

// A tab inside each class, so no menu entry. Students will reach it once they have class pages.
export const manifest = {
  id: "discussions",
  name: "Discussions",
  roles: ["teacher", "admin", "student"],
  pages: [{ path: "/classes/$sectionId/discussions", title: "Discussions" }],
  nav: [],
  permissions: ["discussions.read", "discussions.write"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
