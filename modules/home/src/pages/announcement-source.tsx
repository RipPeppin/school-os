// A direct link rechecks the exact notice instead of relying on the short home feed.
import { useTranslation } from "react-i18next";
import { errorKind } from "@school-os/contract";
import { Page, PageHeader } from "@school-os/ui/components/page";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import { useAnnouncements, useMe } from "../hooks.ts";
import { AnnouncementList } from "../widgets/announcement-list.tsx";

export default function AnnouncementSource({ id }: { id: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const query = useAnnouncements(undefined, id);
  return (
    <Page width="narrow">
      <PageHeader title={t("home.announcements")} />
      {query.isError ? (
        <QueryError kind={errorKind(query.error)} onRetry={query.refetch} />
      ) : query.isPending || query.isFetching ? (
        <ListSkeleton rows={1} />
      ) : (
        <AnnouncementList items={query.data} today={me.today} full />
      )}
    </Page>
  );
}
