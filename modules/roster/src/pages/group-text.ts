// How a group's kind, days and times read, shared by its pages and pop-ups.
import { useTranslation } from "react-i18next";
import { DEFAULT_GROUP_KINDS, type GroupKind } from "@school-os/contract";

export const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
// 2024-01-01 was a Monday, so day n of the week is January n.
export const dayName = (day: number, lang: string, weekday: "short" | "long" = "short") =>
  new Intl.DateTimeFormat(lang, { weekday }).format(new Date(2024, 0, day));

/** A kind's name; a starting kind the school hasn't renamed shows in the reader's language. */
type KindKey = "groups.unknownKind" | `groups.kinds.${(typeof DEFAULT_GROUP_KINDS)[number]["id"]}`;
// Only the keys used here: the full typed t is too deep for tsc to compare.
export const kindNameIn = (t: (key: KindKey) => string) => (kind: GroupKind | undefined) => {
  if (!kind) return t("groups.unknownKind");
  const starter = DEFAULT_GROUP_KINDS.find((k) => k.id === kind.id && k.name === kind.name);
  return starter ? t(`groups.kinds.${starter.id}`) : kind.name;
};

export function useKindName() {
  return kindNameIn(useTranslation().t);
}
