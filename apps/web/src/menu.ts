import {
  hasRole,
  type ModuleManifest,
  navFor,
  type Person,
  worksInClasses,
} from "@school-os/contract";
import { manifest as attendance } from "@school-os/module-attendance";
import { manifest as admin } from "@school-os/module-admin";
import { manifest as cafeteria } from "@school-os/module-cafeteria";
import { manifest as calendar } from "@school-os/module-calendar";
import { manifest as home } from "@school-os/module-home";
import { manifest as gradebook } from "@school-os/module-gradebook";
import { manifest as messages } from "@school-os/module-messages";
import { manifest as staffHub } from "@school-os/module-staff-hub";
import { manifest as projects } from "@school-os/module-projects";
import { manifest as roster } from "@school-os/module-roster";
import { manifest as discussions } from "@school-os/module-discussions";
import { manifest as units } from "@school-os/module-units";
import { manifest as quizzes } from "@school-os/module-quizzes";
import { manifest as rubrics } from "@school-os/module-rubrics";
import { manifest as standards } from "@school-os/module-standards";
import { manifest as documents } from "@school-os/module-documents";
import { manifest as surveys } from "@school-os/module-surveys";
import { manifest as core } from "./core/manifest.ts";

/** Menu order. A module only shows for the roles its manifest names (ADR 0005). */
export const manifests: ModuleManifest[] = [
  core,
  home,
  roster,
  gradebook,
  units,
  discussions,
  quizzes,
  rubrics,
  standards,
  attendance,
  messages,
  staffHub,
  calendar,
  cafeteria,
  projects,
  documents,
  surveys,
  admin,
];

/** A module can contribute search results independently of whether it has its own menu entry. */
export function recordLabels(modules: readonly ModuleManifest[]) {
  const labels: ModuleManifest["records"] = {};
  for (const module of modules) Object.assign(labels, module.records);
  return labels;
}

/** "/classes/$sectionId/discussions" covers "/classes/sec-1/discussions" and the pages under it. */
const covers = (to: string, pathname: string) => {
  const parts = pathname.split("/");
  return to === "/"
    ? pathname === "/"
    : to.split("/").every((seg, i) => (seg.startsWith("$") ? !!parts[i] : seg === parts[i]));
};

/**
 * The child a menu entry opens for a parent: Home and Classes keep the one picked (issue 800).
 * Staff who are also parents but have no classes of their own open Classes on a child.
 */
export function childFor(
  to: string,
  { person, students }: { person: Person; students: readonly Person[] },
  picked?: string,
) {
  if (!hasRole(person, "parent")) return undefined;
  const child = students.find((s) => s.id === picked)?.id;
  const staff = hasRole(person, "teacher") || hasRole(person, "admin");
  if (to === "/") return staff ? undefined : child;
  if (to !== "/classes" || worksInClasses(person)) return undefined;
  return child ?? (staff ? students[0]?.id : undefined);
}

/**
 * The help page for the screen at this path (#29): the closest menu entry or module screen. Staff and
 * families share the address of Classes, so the person's own menu entry comes first.
 */
export function helpSlugFor(pathname: string, person: Person): string {
  const screens = [
    ...navFor(manifests, person),
    ...manifests.flatMap((m) => [
      ...m.nav,
      ...m.pages.flatMap((p) => ("helpSlug" in p ? [{ to: p.path, helpSlug: p.helpSlug }] : [])),
    ]),
  ];
  const match = screens
    .filter((s) => covers(s.to, pathname))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return match?.helpSlug ?? "getting-started";
}
