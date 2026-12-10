import { manifest as attendance } from "@school-os/module-attendance";
import { manifest as admin } from "@school-os/module-admin";
import { manifest as calendar } from "@school-os/module-calendar";
import { manifest as home } from "@school-os/module-home";
import { manifest as gradebook } from "@school-os/module-gradebook";
import { manifest as messages } from "@school-os/module-messages";
import { manifest as projects } from "@school-os/module-projects";
import { manifest as roster } from "@school-os/module-roster";
import { manifest as discussions } from "@school-os/module-discussions";
import { manifest as core } from "./core/manifest.ts";

/** Menu order. A module only shows for the roles its manifest names (ADR 0005). */
export const manifests = [
  core,
  home,
  roster,
  discussions,
  gradebook,
  attendance,
  messages,
  calendar,
  projects,
  admin,
];

/** The help page for the screen at this path (#29): the closest menu entry or module screen. */
export function helpSlugFor(pathname: string): string {
  const screens = manifests.flatMap((m) => [
    ...(m.nav ?? []),
    ...m.pages.flatMap((p) => ("helpSlug" in p ? [{ to: p.path, helpSlug: p.helpSlug }] : [])),
  ]);
  const parts = pathname.split("/");
  // "/classes/$sectionId/grades" matches "/classes/sec-1/grades" and the pages under it.
  const covers = (to: string) =>
    to === "/"
      ? pathname === "/"
      : to.split("/").every((seg, i) => (seg.startsWith("$") ? !!parts[i] : seg === parts[i]));
  const match = screens.filter((s) => covers(s.to)).sort((a, b) => b.to.length - a.to.length)[0];
  return match?.helpSlug ?? "getting-started";
}
