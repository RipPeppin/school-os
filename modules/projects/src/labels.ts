import type { CardLabel, LegacyPerson as Person } from "@school-os/contract";
import type { tint } from "@school-os/ui/lib/tint";

export const LABELS: Record<CardLabel, { name: string; color: keyof typeof tint }> = {
  urgent: { name: "Urgent", color: "rose" },
  event: { name: "Event", color: "blue" },
  admin: { name: "Admin", color: "violet" },
  facilities: { name: "Facilities", color: "amber" },
  fundraising: { name: "Fundraising", color: "green" },
};

export const fullName = (p: Person) => `${p.givenName} ${p.familyName}`;

/** Today as YYYY-MM-DD in the viewer's time zone, to compare with due dates. */
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const dueFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
// Noon local time, so the date never shifts a day in any time zone.
export const formatDue = (dueOn: string) => dueFormat.format(new Date(`${dueOn}T12:00:00`));
