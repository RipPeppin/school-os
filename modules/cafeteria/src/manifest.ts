import { UtensilsIcon } from "lucide-react";
import { type ModuleManifest } from "@school-os/contract";

export const manifest = {
  id: "cafeteria",
  name: "Cafeteria",
  // Families order for their children and staff for themselves; the school chooses which (issue 487).
  roles: ["parent", "teacher", "admin"],
  pages: [
    { path: "/lunch", title: "Lunch" },
    { path: "/lunch/manage", title: "Lunch menus and orders", helpSlug: "order-lunch" },
  ],
  nav: [{ to: "/lunch", labelKey: "nav.lunch", icon: UtensilsIcon, helpSlug: "order-lunch" }],
  commands: [],
  records: { meal: "palette.meals" },
  permissions: ["lunch.order.own", "lunch.manage"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
