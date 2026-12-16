import { type AnnouncementCard, canChangeAnnouncement } from "@school-os/contract";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { ErrorText } from "@school-os/ui/components/error-text";
import { toast } from "@school-os/ui/components/toast";
import { gradeName, personName, relativeDay } from "@school-os/ui/lib/format";
import { messageIcon } from "@school-os/ui/lib/icons";

import { useDeleteAnnouncement, useMe } from "../hooks.ts";
import { AnnouncementDialog } from "./announcement-form.tsx";

/**
 * Newest first, cut to two lines. Each opens in full in a dialog, where its author can edit or
 * delete it. Each card says who sent it and to whom, so a family knows whether it's theirs and who
 * to ask. Emergency notices carry an icon and colour, never colour alone.
 */
export function AnnouncementList({
  items,
  today,
  limit = 3,
  showAudience = true,
}: {
  items: AnnouncementCard[];
  today: string;
  limit?: number;
  /** Off inside a class, where every card is for that class. */
  showAudience?: boolean;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const remove = useDeleteAnnouncement();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<AnnouncementCard | null>(null);
  const [confirming, setConfirming] = useState(false);
  const open = items.find((a) => a.id === openId) ?? null;
  const meta = (a: AnnouncementCard) => {
    const from = a.postedAs ? t(`announcements.${a.postedAs}`) : personName(a.author);
    const to =
      a.audience.scope === "school"
        ? t("announcements.wholeSchool")
        : a.audience.scope === "grade"
          ? gradeName(a.audience.gradeLevel)
          : a.audience.scope === "staff"
            ? t("announcements.allStaff")
            : a.audience.scope === "staffGroup"
              ? (a.groupName ?? t("announcements.staff"))
              : a.audience.scope === "group"
                ? a.groupName
                  ? t(
                      a.audience.to === "staff"
                        ? "announcements.groupStaff"
                        : "announcements.groupFamilies",
                      { group: a.groupName },
                    )
                  : t(
                      a.audience.to === "staff"
                        ? "announcements.removedGroupStaff"
                        : "announcements.removedGroupFamilies",
                    )
                : a.courseName;
    return [
      from,
      showAudience && to,
      relativeDay(a.publishedAt, today),
      a.editedAt && t("announcements.edited"),
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const show = (id: string | null) => {
    setOpenId(id);
    setConfirming(false);
    remove.reset();
  };

  if (items.length === 0)
    return <p className="text-sm text-muted-foreground">{t("announcements.none")}</p>;
  return (
    <>
      <ul className="flex flex-col gap-3">
        {items.slice(0, limit).map((a) => {
          const Icon = a.urgent ? messageIcon.urgent : messageIcon.announcement;
          return (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => show(a.id)}
                className="flex w-full gap-3 rounded-xl border bg-card p-3 text-start outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon
                  className={
                    a.urgent
                      ? "mt-0.5 size-4 shrink-0 text-destructive"
                      : "mt-0.5 size-4 shrink-0 text-muted-foreground"
                  }
                  aria-hidden
                />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium">
                    {a.urgent && <span className="sr-only">{t("announcements.urgent")}: </span>}
                    <bdi>{a.title}</bdi>
                  </span>
                  <span dir="auto" className="line-clamp-2 text-sm text-muted-foreground">
                    {a.body}
                  </span>
                  <bdi className="text-xs text-muted-foreground">{meta(a)}</bdi>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <Dialog open={open !== null} onOpenChange={(o) => !o && show(null)}>
        <DialogContent>
          {open && (
            <>
              <DialogHeader>
                <DialogTitle dir="auto">{open.title}</DialogTitle>
                <DialogDescription>
                  {open.urgent && `${t("announcements.urgent")} · `}
                  <bdi>{meta(open)}</bdi>
                </DialogDescription>
              </DialogHeader>
              <p dir="auto" className="whitespace-pre-line">
                {open.body}
              </p>
              {canChangeAnnouncement(me.person, open) &&
                (confirming ? (
                  <DialogFooter className="flex-wrap items-center">
                    <p className="me-auto text-sm">{t("announcements.deleteWarning")}</p>
                    {remove.isError && <ErrorText>{t("announcements.notDeleted")}</ErrorText>}
                    <Button variant="ghost" onClick={() => setConfirming(false)}>
                      {t("announcements.cancel")}
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={remove.isPending}
                      onClick={() =>
                        remove.mutate(
                          { id: open.id },
                          {
                            onSuccess: () => {
                              toast.add({ title: t("announcements.deleted") });
                              show(null);
                            },
                          },
                        )
                      }
                    >
                      {t("announcements.confirmDelete")}
                    </Button>
                  </DialogFooter>
                ) : (
                  <DialogFooter>
                    <Button variant="ghost" onClick={() => setConfirming(true)}>
                      {t("announcements.delete")}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setEditing(open);
                        show(null);
                      }}
                    >
                      {t("announcements.edit")}
                    </Button>
                  </DialogFooter>
                ))}
            </>
          )}
        </DialogContent>
      </Dialog>
      {editing && (
        <AnnouncementDialog
          key={editing.id}
          open
          onOpenChange={(o) => !o && setEditing(null)}
          editing={editing}
        />
      )}
    </>
  );
}
