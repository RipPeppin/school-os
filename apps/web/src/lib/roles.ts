import { hasRole, type Person } from "@school-os/contract";
import { gradeName } from "@school-os/ui/lib/format";
import i18n from "./i18n.ts";

/** "Parent", "Student · Grade 7", "Math teacher", "Principal", "4th grade teacher · Parent". */
export function roleLabel(person: Person) {
  if (!person.roles.length) return i18n.t("roles.none");
  if (hasRole(person, "student"))
    return `${i18n.t("roles.student")} · ${gradeName(person.gradeLevel ?? 0)}`;
  const staff = hasRole(person, "admin")
    ? i18n.t(`roles.${person.permissions[0] ?? "office"}`)
    : hasRole(person, "teacher")
      ? (person.title ?? i18n.t("roles.teacher"))
      : undefined;
  if (!staff) return i18n.t("roles.parent");
  return hasRole(person, "parent") ? `${staff} · ${i18n.t("roles.parent")}` : staff;
}
