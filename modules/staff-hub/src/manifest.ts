import { MessagesSquareIcon } from "lucide-react";
import { usesStaffHub, type ModuleManifest } from "@school-os/contract";

export const manifest = {
  id: "staff-hub",
  name: "Staff Hub",
  roles: ["teacher", "admin"],
  pages: [{ path: "/staff-hub", title: "Staff Hub" }],
  nav: [
    {
      to: "/staff-hub",
      labelKey: "nav.staffHub",
      icon: MessagesSquareIcon,
      helpSlug: "staff-hub",
      visible: usesStaffHub,
      badge: "unread-staff",
    },
  ],
  commands: [],
  records: {
    staff: "palette.staff",
    message: "palette.messages",
    decision: "palette.decisions",
    staffGroup: "palette.staffGroups",
    channel: "palette.channels",
    document: "palette.documents",
  },
  permissions: ["staffHub.read.own", "staffHub.send"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;
