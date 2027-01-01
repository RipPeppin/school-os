// What one last day for several students does, before and after the save. Shared by every screen
// that sets one (issues 949 and 950), so they say the same and undo the same.
import { Undo2Icon } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type {
  GroupLeavingPreview,
  GroupLeavingResult,
  GroupUndoResult,
  StudentBooking,
} from "@school-os/contract";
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
import { firstName, personName } from "@school-os/ui/lib/format";

import {
  useMe,
  useUndoLeavingGroup,
  type useGroupLeavingPreview,
  type useGroupLeavingSave,
} from "../hooks.ts";
import { day, useBookingText } from "./student-leaving.tsx";

export type GroupLeavingDone =
  | { kind: "saved"; result: GroupLeavingResult }
  | { kind: "undone"; result: GroupUndoResult };

function useList() {
  const { i18n } = useTranslation();
  return (items: string[]) => new Intl.ListFormat(i18n.language).format(items);
}

/** A count that opens to the names behind it. */
function Counted({ summary, lines }: { summary: string; lines: string[] }) {
  return (
    <li className="-ms-4 list-none">
      <details>
        <summary className="min-h-6 cursor-pointer py-0.5">{summary}</summary>
        <ul className="mt-1 mb-2 flex list-disc flex-col gap-1 ps-9 text-muted-foreground">
          {lines.map((line, i) => (
            <li key={i}>
              <bdi>{line}</bdi>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

/** Cancelled, booked again and lost, as counts. */
function Bookings({
  cancelled,
  restored,
  lost,
}: Record<"cancelled" | "restored" | "lost", StudentBooking[]>) {
  const { t } = useTranslation();
  const booking = useBookingText();
  const groups = [
    ["cancelledConferences", cancelled.filter((b) => b.booking.kind === "conference")],
    ["cancelledLunches", cancelled.filter((b) => b.booking.kind === "lunch")],
    ["restored", restored],
    ["lost", lost],
  ] as const;
  return groups.map(([key, list]) =>
    list.length ? (
      <Counted
        key={key}
        summary={t(`students.group.${key}`, { count: list.length })}
        lines={list.map((b) =>
          t("students.group.forStudent", {
            name: personName(b.student),
            booking: booking(b.booking),
          }),
        )}
      />
    ) : null,
  );
}

/** What saving `lastDay` for `count` students will do, or that it can't be told yet. */
export function GroupLeavingHappens({
  preview,
  heading: Heading,
  ...what
}: {
  preview: ReturnType<typeof useGroupLeavingPreview>;
  heading: "h2" | "h3";
  count: number;
  lastDay: string;
  /** More lines, about what this screen replaces. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <section
      aria-live="polite"
      aria-busy={!preview.data}
      aria-labelledby={id}
      className="flex flex-col gap-1.5"
    >
      <Heading id={id} className="text-sm font-medium">
        {t("students.leaving.happens")}
      </Heading>
      {preview.data ? (
        <Happens preview={preview.data} {...what} />
      ) : preview.isError ? (
        <>
          <ErrorText>{t("students.leaving.noPreview")}</ErrorText>
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={preview.isFetching}
            onClick={() => void preview.refetch()}
          >
            {t("queryError.retry")}
          </Button>
        </>
      ) : (
        <p className="text-muted-foreground">{t("students.leaving.checking")}</p>
      )}
    </section>
  );
}

function Happens({
  preview,
  count,
  lastDay,
  children,
}: {
  preview: GroupLeavingPreview;
  count: number;
  lastDay: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const list = useList();
  const today = useMe().today;
  const gone = new Date(`${lastDay}T00:00:00Z`);
  gone.setUTCDate(gone.getUTCDate() + 1);
  const staying = preview.stays.reduce((n, s) => n + s.parents.length, 0);
  const teachers = new Set(
    [...preview.cancelled, ...preview.restored].flatMap((b) =>
      b.booking.kind === "conference" ? [b.booking.teacher.id] : [],
    ),
  ).size;
  return (
    <ul className="flex list-disc flex-col gap-1 ps-5 wrap-anywhere">
      <li>
        {t("students.group.offLists", {
          count,
          day: day(gone.toISOString().slice(0, 10), today),
        })}
      </li>
      {children}
      {preview.stops.length > 0 && (
        <Counted
          summary={t("students.group.stops", { count: preview.stops.length })}
          lines={preview.stops.map(personName)}
        />
      )}
      {staying > 0 && (
        <Counted
          summary={t("students.group.stays", { count: staying })}
          lines={preview.stays.map((s) =>
            t("students.leaving.stays", {
              count: s.parents.length,
              parents: list(s.parents.map(firstName)),
              children: list(s.children.map(firstName)),
            }),
          )}
        />
      )}
      <Bookings {...preview} />
      {teachers > 0 && <li>{t("students.group.teachersTold", { count: teachers })}</li>}
      {teachers > 0 && preview.familyTold && <li>{t("students.group.familiesTold")}</li>}
      <li>{t("students.group.kept")}</li>
    </ul>
  );
}

/** Asks before leaving a page whose save is running or has no answer yet. */
export function GroupLeavingStay({
  leaving,
}: {
  leaving: ReturnType<typeof useGroupLeavingSave>["leaving"];
}) {
  const { t } = useTranslation();
  if (leaving.status !== "blocked") return null;
  return (
    <Dialog open onOpenChange={(open) => !open && leaving.reset()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("students.group.leavePage")}</DialogTitle>
          <DialogDescription>{t("students.group.leavePageHelp")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={leaving.proceed}>
            {t("students.group.leave")}
          </Button>
          <Button type="button" onClick={leaving.reset}>
            {t("students.group.stay")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What the last save did, with its Undo. Takes the focus when it changes: the pressed button is gone. */
export function GroupLeavingSaved({
  done,
  disabled,
  seen = false,
  onUndone,
}: {
  done: GroupLeavingDone;
  disabled?: boolean;
  /** Shown before, so it leaves the focus alone. */
  seen?: boolean;
  onUndone: (result: GroupUndoResult) => void;
}) {
  const { t } = useTranslation();
  const list = useList();
  const undo = useUndoLeavingGroup();
  const status = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    if (done && !seen) status.current?.focus();
  }, [done, seen]);
  // Changed since the save, so left as they are.
  const left = done.kind === "undone" ? done.result.skipped : done.result.changedSince;
  const count =
    done.kind === "undone" ? done.result.undone : done.result.saved.length + left.length;
  const saved = done.kind === "saved" ? done.result.saved : [];
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card p-4 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <output ref={status} tabIndex={-1} className="font-medium outline-none">
          {done.kind === "undone"
            ? t("students.group.undone", { count })
            : count
              ? t("students.group.saved", { count })
              : t("students.group.unchanged")}
        </output>
        {saved.length > 0 && (
          <Button
            type="button"
            variant="outline"
            disabled={disabled || undo.isPending}
            onClick={() => undo.mutate({ saved }, { onSuccess: onUndone })}
          >
            <Undo2Icon data-icon="inline-start" aria-hidden="true" />
            {t("students.leaving.undo")}
          </Button>
        )}
      </div>
      {left.length > 0 && (
        <p className="text-sm">
          {t("students.group.skipped", { names: list(left.map(personName)) })}
        </p>
      )}
      <ul className="flex flex-col gap-1 ps-4 text-sm empty:hidden">
        <Bookings {...done.result} />
      </ul>
      {undo.isError && undo.variables.saved === saved && (
        <ErrorText>{t("students.group.undoFailed")}</ErrorText>
      )}
    </div>
  );
}
