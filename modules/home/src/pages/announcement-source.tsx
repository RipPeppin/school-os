// A direct link rechecks the exact notice instead of relying on the short home feed.
import { useTranslation } from "react-i18next";
import { errorKind } from "@school-os/contract";
import { Page, PageHeader } from "@school-os/ui/components/page";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import { useAnnouncements, useMe } from "../hooks.ts";
import { AnnouncementList } from "../widgets/announcement-list.tsx";

/** Failures that say nothing about who may read the notice. */
const lost = ["network", "server", "unknown"];

export default function AnnouncementSource({ id }: { id: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const query = useAnnouncements(undefined, id);
  // Only once the server has answered since this page opened. A later load keeps what is shown, so
  // that an editor opened from it stays; a refusal still replaces it.
  const shown = query.isFetchedAfterMount && query.data;
  return (
    <Page width="narrow">
      <PageHeader title={t("home.announcements")} />
      {query.isError && !(shown && lost.includes(errorKind(query.error))) ? (
        <QueryError kind={errorKind(query.error)} onRetry={query.refetch} />
      ) : !shown ? (
        <ListSkeleton rows={1} />
      ) : (
        <AnnouncementList items={shown} today={me.today} full />
      )}
    </Page>
  );
}
