import { errorKind, mayInClass } from "@school-os/contract";
import { MessagesSquareIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@school-os/ui/components/empty";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { shortDate } from "@school-os/ui/lib/format";
import { useDiscussions, useMe, useSections } from "../hooks.ts";
import { ToDiscussion, type Place } from "./discussion-link.tsx";
import { NewDiscussion } from "./new-discussion.tsx";

/** A class's discussions, newest first, and the form to start one for staff. */
export function DiscussionList({ place }: { place: Place }) {
  const { sectionId } = place;
  const { t } = useTranslation();
  const discussions = useDiscussions(sectionId);
  const me = useMe();
  const section = useSections().data?.find((item) => item.id === sectionId);
  const [creating, setCreating] = useState(false);
  const canStart = Boolean(
    me.data && section && mayInClass(me.data.person, section, "changeGrades"),
  );

  return (
    <PageSection
      title={t("classes.tabs.discussions")}
      className="max-w-3xl"
      actions={
        canStart &&
        !creating && <Button onClick={() => setCreating(true)}>{t("discussions.new")}</Button>
      }
    >
      <div className="flex flex-col gap-4">
        {creating && <NewDiscussion sectionId={sectionId} onClose={() => setCreating(false)} />}
        {!discussions.data ? (
          discussions.isError ? (
            <QueryError kind={errorKind(discussions.error)} onRetry={discussions.refetch} />
          ) : (
            <ListSkeleton rows={2} />
          )
        ) : discussions.data.length === 0 ? (
          !creating && (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessagesSquareIcon />
                </EmptyMedia>
                <EmptyTitle>{t("discussions.none")}</EmptyTitle>
                <EmptyDescription>{t("discussions.noneDetail")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        ) : (
          <ul className="flex flex-col gap-3">
            {discussions.data.map((d) => (
              <li key={d.id}>
                <ToDiscussion
                  place={place}
                  open={d.id}
                  className="flex flex-col gap-1 rounded-xl border bg-card p-4 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <span dir="auto" className="font-medium">
                    {d.title}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {[
                      d.assignmentId && t("discussions.graded"),
                      t("discussions.replies", { count: d.replyCount }),
                      d.minWords > 0 && t("discussions.minWords", { count: d.minWords }),
                      shortDate(d.createdAt),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </ToDiscussion>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageSection>
  );
}
