import type { Person } from "@school-os/contract";
import i18n from "./i18n.ts";

/** The name to show: the Arabic spelling in Arabic when the school has one. */
export function personName(person: Pick<Person, "givenName" | "familyName" | "arabicName">) {
  if (i18n.language === "ar" && person.arabicName) return person.arabicName;
  return `${person.givenName} ${person.familyName}`;
}

export function initials(person: Pick<Person, "givenName" | "familyName">) {
  return `${person.givenName[0] ?? ""}${person.familyName[0] ?? ""}`.toUpperCase();
}

export function gradeName(level: number) {
  return level === 0 ? i18n.t("common.kindergarten") : i18n.t("common.grade", { level });
}
