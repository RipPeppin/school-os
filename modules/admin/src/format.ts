import type { Person } from "@school-os/contract";
import { useTranslation } from "react-i18next";

const parse = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);

/** Dates, times and names in the viewer's language. */
export function useFormat() {
  const { t, i18n } = useTranslation();
  const ar = i18n.language === "ar";
  // Western digits in Arabic too: dates must match what the school prints in English.
  const locale = ar ? "ar-u-nu-latn" : "en-US";
  /** "Wed, Dec 9" */
  const shortDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric" }).format(
      parse(iso),
    );
  return {
    shortDate,
    /** "on Wed, Dec 9" or "from Wed, Dec 9 to Fri, Dec 11" */
    coverDays: ({ startsOn, endsOn }: { startsOn: string; endsOn: string }) =>
      startsOn === endsOn
        ? t("cover.oneDay", { day: shortDate(startsOn) })
        : t("cover.manyDays", { startsOn: shortDate(startsOn), endsOn: shortDate(endsOn) }),
    /** "Dec 9, 2026" */
    date: (iso: string) =>
      new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" }).format(
        parse(iso),
      ),
    time: (iso: string) =>
      new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(parse(iso)),
    /** The Arabic spelling in Arabic when the school has one. */
    personName: (p: Pick<Person, "givenName" | "familyName" | "arabicName">) =>
      ar && p.arabicName ? p.arabicName : `${p.givenName} ${p.familyName}`,
    gradeName: (level: number) =>
      level === 0 ? t("common.kindergarten") : t("common.grade", { level }),
  };
}
