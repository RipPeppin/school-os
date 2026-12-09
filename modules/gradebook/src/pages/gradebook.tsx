import { useTranslation } from "react-i18next";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";

import { GradebookGrid } from "../gradebook-grid.tsx";
import { useMe, useSectionGradebook } from "../hooks.ts";

/** The class's gradebook tab: every student's score on every piece of work that is due. */
export function GradebookPage({ sectionId }: { sectionId: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const book = useSectionGradebook(sectionId);
  return (
    <PageSection title={t("classes.tabs.grades")} description={t("classes.gradebook.howTo")}>
      {book.data ? <GradebookGrid book={book.data} today={me.today} /> : <ListSkeleton rows={8} />}
    </PageSection>
  );
}
