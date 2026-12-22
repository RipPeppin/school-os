import type { SectionId } from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { buttonVariants } from "@school-os/ui/components/button";

import { useCoverage } from "../hooks.ts";

/** Opens the class's coverage, for whoever may read its work. Nothing in a class with no standards to show. */
export function CoverageLink({ sectionId }: { sectionId: SectionId }) {
  const { t } = useTranslation();
  const first = useCoverage(sectionId).data?.pages[0];
  if (!first?.standards.length) return null;
  return (
    <Link
      to="/classes/$sectionId/units/coverage"
      params={{ sectionId }}
      className={buttonVariants({ variant: "outline", className: "max-sm:min-h-11" })}
    >
      {t("standards.coverage.title")}
    </Link>
  );
}
