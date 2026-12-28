import { Link } from "@tanstack/react-router";
import { errorKind, type SectionId } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import { PageHeader, PageSection } from "@school-os/ui/components/page";
import { DiscussionList } from "../components/discussion-list.tsx";
import { DiscussionThread } from "../components/discussion-thread.tsx";
import { useMe, useMySections } from "../hooks.ts";

/** The class's Discussions tab: the list, or one discussion when `open` is set. */
export function DiscussionsPage({
  sectionId,
  open,
  student = false,
}: {
  sectionId: SectionId;
  open?: string | undefined;
  /** On the student's own page rather than the class tab. */
  student?: boolean;
}) {
  const place = { sectionId, student };
  return open ? <DiscussionThread id={open} place={place} /> : <DiscussionList place={place} />;
}

/** A student's discussions, one class at a time (?class=), and one discussion (?open=). */
export function StudentDiscussionsPage({
  classId,
  open,
}: {
  classId?: string | undefined;
  open?: string | undefined;
}) {
  const { t } = useTranslation();
  const sections = useMySections();
  // Discussions are closed to a student who left, so say that instead of listing classes (issue 925).
  if (useMe().data?.students[0]?.left)
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("discussions.title")} />
        <p className="text-muted-foreground">
          {t("discussions.left")}{" "}
          <Link to="/classes" className="underline underline-offset-4">
            {t("discussions.seeGrades")}
          </Link>
        </p>
      </div>
    );
  if (!sections.data)
    return sections.isError ? (
      <QueryError kind={errorKind(sections.error)} onRetry={sections.refetch} />
    ) : (
      <ListSkeleton rows={5} />
    );
  const current = sections.data.find((s) => s.id === classId) ?? sections.data[0];
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("discussions.title")} />
      {!current ? (
        <p className="text-muted-foreground">{t("discussions.noClasses")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_3fr]">
          <PageSection title={t("discussions.classes")}>
            <ul className="flex flex-col gap-2">
              {sections.data.map((s) => (
                <li key={s.id}>
                  <Link
                    to="/discussions"
                    search={{ class: s.id }}
                    aria-current={s.id === current.id ? "true" : undefined}
                    className="flex rounded-xl border bg-card p-3 font-medium outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring aria-[current]:border-primary aria-[current]:ring-1 aria-[current]:ring-primary"
                  >
                    <span dir="auto">{s.courseName}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </PageSection>
          <DiscussionsPage key={current.id} sectionId={current.id} open={open} student />
        </div>
      )}
    </div>
  );
}
