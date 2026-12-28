import { errorKind } from "@school-os/contract";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";

import { useAllNews, useMe } from "../hooks.ts";
import { AnnouncementList } from "../widgets/announcement-list.tsx";

/** Everything the viewer was sent, newest first, the news that left Home included (issue 771). */
export function NewsPage() {
  const { t } = useTranslation();
  const { today } = useMe();
  const news = useAllNews();
  const list = useRef<HTMLDivElement>(null);
  // The button goes away on the last page, so the first notice it loaded takes the focus.
  const asked = useRef<{ button: Element; shown: number }>(undefined);
  const shown = news.items?.length ?? 0;
  useEffect(() => {
    if (!asked.current || shown <= asked.current.shown) return;
    const { button, shown: before } = asked.current;
    asked.current = undefined;
    // Someone who has moved on keeps their place.
    if (document.activeElement !== document.body && document.activeElement !== button) return;
    list.current?.querySelectorAll<HTMLElement>("li > button")[before]?.focus();
  }, [shown]);
  return (
    <Page width="narrow">
      <PageHeader title={t("announcements.all")} description={t("announcements.allHelp")} />
      {news.items ? (
        <div ref={list}>
          <AnnouncementList items={news.items} today={today} limit={Infinity} />
        </div>
      ) : news.isError ? (
        <QueryError kind={errorKind(news.error)} onRetry={news.refetch} />
      ) : (
        <ListSkeleton />
      )}
      {news.isFetchNextPageError && <ErrorText>{t("announcements.olderFailed")}</ErrorText>}
      {news.hasNextPage && (
        <Button
          variant="outline"
          className="w-full"
          disabled={news.isFetchingNextPage}
          focusableWhenDisabled
          onClick={(e) => {
            asked.current = { button: e.currentTarget, shown };
            void news.fetchNextPage();
          }}
        >
          {t("announcements.older")}
        </Button>
      )}
    </Page>
  );
}
