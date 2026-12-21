import type { NamedAnswers, SurveyAudience } from "@school-os/contract";
import { gradeName } from "@school-os/ui/lib/format";
import { useTranslation } from "react-i18next";

const parse = (iso: string) => new Date(`${iso}T00:00:00`);

/** Audiences, names, and a date with its year, in the viewer's language. */
export function useSurveyText() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ar" ? "ar-u-nu-latn" : "en-US";
  return {
    /** With the year, for a date in a later year. */
    longDate: (iso: string) =>
      new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(
        parse(iso),
      ),
    personName: (p: NamedAnswers["person"]) =>
      i18n.language === "ar" && p.arabicName ? p.arabicName : `${p.givenName} ${p.familyName}`,
    audience: (a: SurveyAudience) =>
      a.kind === "staff" || a.grades.length === 0
        ? t(`surveys.audience.${a.kind}`)
        : t(`surveys.audience.${a.kind}In`, {
            grades: new Intl.ListFormat(i18n.language).format(a.grades.map(gradeName)),
          }),
  };
}
