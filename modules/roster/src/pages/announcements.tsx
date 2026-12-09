import { useTranslation } from "react-i18next";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { shortDate } from "@school-os/ui/lib/format";
import { messageIcon } from "@school-os/ui/lib/icons";

import { useClassAnnouncements } from "../hooks.ts";

/** The class's Announcements tab, newest first. Urgent notices carry an icon and colour, never colour alone. */
export function AnnouncementsPage({ sectionId }: { sectionId: string }) {
  const { t } = useTranslation();
  const announcements = useClassAnnouncements(sectionId);
  return (
    <PageSection title={t("classes.tabs.announcements")} className="max-w-3xl">
      {!announcements.data ? (
        <ListSkeleton rows={3} />
      ) : announcements.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("classes.announcements.none")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {announcements.data.map((a) => {
            const Icon = a.urgent ? messageIcon.urgent : messageIcon.announcement;
            return (
              <li key={a.id} className="flex gap-3 rounded-xl border bg-card p-4">
                <Icon
                  className={
                    a.urgent
                      ? "mt-0.5 size-4 shrink-0 text-destructive"
                      : "mt-0.5 size-4 shrink-0 text-muted-foreground"
                  }
                  aria-hidden
                />
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="font-medium">
                    {a.urgent && (
                      <span className="sr-only">{t("classes.announcements.urgent")}: </span>
                    )}
                    <bdi>{a.title}</bdi>
                  </h3>
                  <p dir="auto" className="text-sm text-muted-foreground">
                    {a.body}
                  </p>
                  <p className="text-xs text-muted-foreground">{shortDate(a.publishedAt)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </PageSection>
  );
}
