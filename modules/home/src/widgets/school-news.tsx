import { errorKind, isStaffNotice, mayPostToStaff } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";

import { useAnnouncements, useMe } from "../hooks.ts";
import { AnnouncementList } from "./announcement-list.tsx";
import { NewAnnouncementButton } from "./announcement-form.tsx";

/** School-wide and staff announcements on a staff Home, in a quieter style than what needs them. */
export default function SchoolNews() {
  const { t } = useTranslation();
  const me = useMe();
  const announcements = useAnnouncements();
  return (
    <PageSection
      title={t("home.announcements")}
      // A department head, say, posts to their own staff groups from here (issue 566).
      actions={mayPostToStaff(me.person) && <NewAnnouncementButton />}
    >
      {announcements.data ? (
        <AnnouncementList
          onHome
          quiet
          // Class notices are the teacher's own posts (issue 470).
          items={announcements.data.filter(
            (a) => !a.alertTo && (a.audience.scope === "school" || isStaffNotice(a.audience)),
          )}
          today={me.today}
        />
      ) : announcements.isError ? (
        <QueryError kind={errorKind(announcements.error)} onRetry={announcements.refetch} />
      ) : (
        <ListSkeleton rows={2} />
      )}
    </PageSection>
  );
}
