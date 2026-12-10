import { DownloadIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";

import { gradesCsv } from "../export.ts";
import { GradebookGrid } from "../gradebook-grid.tsx";
import { useMe, useSectionGradebook } from "../hooks.ts";

/** The class's gradebook tab: every student's score on every piece of work that is due. */
export function GradebookPage({ sectionId }: { sectionId: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const book = useSectionGradebook(sectionId);
  const download = () => {
    if (!book.data) return;
    const csv = gradesCsv(book.data, me.school.scoreScale);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `grades-${book.data.section.courseName}-${me.today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <PageSection
      title={t("classes.tabs.grades")}
      description={t("classes.gradebook.howTo")}
      actions={
        <Button variant="outline" size="sm" onClick={download} disabled={!book.data}>
          <DownloadIcon aria-hidden />
          {t("classes.gradebook.export")}
        </Button>
      }
    >
      {book.data ? <GradebookGrid book={book.data} today={me.today} /> : <ListSkeleton rows={8} />}
    </PageSection>
  );
}
