import { errorKind } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";

import { useMe, useStudentHome } from "../hooks.ts";
import { AnnouncementList } from "./announcement-list.tsx";

/** The newest announcements for a student, in a quieter style than what needs them. */
export default function StudentNews() {
  const { t } = useTranslation();
  const { today } = useMe();
  const { data, isError, error, refetch } = useStudentHome();
  return (
    <PageSection title={t("home.announcements")}>
      {data ? (
        <AnnouncementList quiet onHome items={data.announcements} today={today} />
      ) : isError ? (
        <QueryError kind={errorKind(error)} onRetry={refetch} />
      ) : (
        <ListSkeleton rows={2} />
      )}
    </PageSection>
  );
}
