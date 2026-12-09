import { HouseIcon } from "lucide-react";
import type { ModuleManifest } from "@school-os/contract";

// Core (ADR 0005): the shell's own entries. Home shows the dashboard module until role homes arrive.
export const manifest = {
  id: "core",
  name: "Core",
  roles: ["parent", "student", "teacher", "admin"],
  pages: [{ path: "/help", title: "Help" }],
  nav: [{ to: "/", labelKey: "nav.home", icon: HouseIcon, helpSlug: "getting-started" }],
  permissions: [],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
