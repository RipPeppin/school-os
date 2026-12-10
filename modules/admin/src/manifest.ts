import {
  FileDownIcon,
  FileUpIcon,
  ShieldCheckIcon,
  UserRoundCheckIcon,
  WebhookIcon,
} from "lucide-react";
import type { ModuleManifest, Person } from "@school-os/contract";

const principal = (p: Person) => p.permissions.includes("principal");

// Admin staff only; each screen narrows further by permission (#26, docs/privacy.md).
export const manifest = {
  id: "admin",
  name: "Admin",
  roles: ["admin"],
  pages: [
    { path: "/import", title: "Import students" },
    { path: "/exports", title: "Data exports" },
    { path: "/permissions", title: "Staff permissions" },
    { path: "/cover", title: "Cover", helpSlug: "arrange-cover" },
    { path: "/webhooks", title: "Webhooks" },
    { path: "/alerts", title: "Emergency alert", helpSlug: "send-emergency-alert" },
  ],
  nav: [
    {
      to: "/import",
      labelKey: "nav.import",
      icon: FileUpIcon,
      helpSlug: "import-students",
      visible: (p) => principal(p) || p.permissions.includes("office"),
    },
    {
      to: "/exports",
      labelKey: "nav.exports",
      icon: FileDownIcon,
      helpSlug: "export-rosters",
      visible: principal,
    },
    {
      to: "/permissions",
      labelKey: "nav.permissions",
      icon: ShieldCheckIcon,
      helpSlug: "staff-permissions",
      visible: principal,
    },
    {
      to: "/cover",
      labelKey: "nav.cover",
      icon: UserRoundCheckIcon,
      helpSlug: "arrange-cover",
      visible: (p) => principal(p) || p.permissions.includes("office"),
    },
    {
      to: "/webhooks",
      labelKey: "nav.webhooks",
      icon: WebhookIcon,
      helpSlug: "webhooks",
      visible: principal,
    },
  ],
  permissions: ["people.write", "people.read", "admin.permissions", "alerts.send"],
  events: { sends: ["student.enrolled", "alert.sent"], receives: [] },
} as const satisfies ModuleManifest;
