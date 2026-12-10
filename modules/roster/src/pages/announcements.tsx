import { type Audience, type SectionId, canAnnounce } from "@school-os/contract";
import { AnnouncementList, NewAnnouncementButton } from "@school-os/module-home";
import { useTranslation } from "react-i18next";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";

import { useClassAnnouncements, useMe, useSections } from "../hooks.ts";

/** The class's Announcements tab, newest first. Its teacher posts here, to this class only. */
export function AnnouncementsPage({ sectionId }: { sectionId: SectionId }) {
  const { t } = useTranslation();
  const me = useMe();
  const section = useSections().data?.find((s) => s.id === sectionId);
  const announcements = useClassAnnouncements(sectionId);
  const audience: Audience = { scope: "section", sectionId };
  return (
    <PageSection
      title={t("classes.tabs.announcements")}
      className="max-w-3xl"
      actions={
        canAnnounce(me.person, audience, section) && <NewAnnouncementButton audience={audience} />
      }
    >
      {!announcements.data ? (
        <ListSkeleton rows={3} />
      ) : announcements.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("classes.announcements.none")}</p>
      ) : (
        <AnnouncementList
          items={announcements.data}
          today={me.today}
          limit={Infinity}
          showAudience={false}
        />
      )}
    </PageSection>
  );
}
