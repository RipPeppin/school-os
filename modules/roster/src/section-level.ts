import type { Section } from "@school-os/contract";
import { gradeName } from "@school-os/ui/lib/format";
import { useTranslation } from "react-i18next";

/** The class's proficiency and grade band, or its academic grade for other classes. */
export function useSectionLevel() {
  const { t } = useTranslation();
  return ({ gradeLevel, placement }: Section) => {
    if (!placement) return gradeName(gradeLevel);
    return t("classes.placement.label", {
      level: t(`classes.placement.levels.${placement.level}`),
      first:
        placement.firstGrade === 0 ? t("classes.placement.kindergarten") : placement.firstGrade,
      last: placement.lastGrade === 0 ? t("classes.placement.kindergarten") : placement.lastGrade,
    });
  };
}
