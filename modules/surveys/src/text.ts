import type { SurveyAudience } from "@school-os/contract";
import { useTranslation } from "react-i18next";

const parse = (iso: string) => new Date(`${iso}T00:00:00`);

/** Dates and audiences in the viewer's language. */
export function useSurveyText() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ar" ? "ar-u-nu-latn" : "en-US";
  const grade = (level: number) =>
    level === 0 ? t("common.kindergarten") : t("common.grade", { level });
  return {
    date: (iso: string) =>
      new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric" }).format(
        parse(iso),
      ),
    /** With the year, for a date in a later year. */
    longDate: (iso: string) =>
      new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(
        parse(iso),
      ),
    audience: (a: SurveyAudience) =>
      a.kind === "staff" || a.grades.length === 0
        ? t(`surveys.audience.${a.kind}`)
        : t(`surveys.audience.${a.kind}In`, {
            grades: new Intl.ListFormat(i18n.language).format(a.grades.map(grade)),
          }),
    grade,
  };
}
