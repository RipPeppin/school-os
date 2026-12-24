import { Link } from "@tanstack/react-router";
import { AttendanceStatus, errorKind } from "@school-os/contract";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Button } from "@school-os/ui/components/button";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { toast } from "@school-os/ui/components/toast";
import { IconTile } from "@school-os/ui/components/icon-tile";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { useDraft } from "@school-os/ui/lib/drafts";
import { longDate, personName } from "@school-os/ui/lib/format";
import { attendanceIcon } from "@school-os/ui/lib/icons";

import { type RegisterOf, usePendingMarks, useRegister, useTakeAttendance } from "../hooks.ts";

/** The chosen mark has the toggle's selected style; only absent and tardy add a colour when chosen. */
const markTone: Partial<Record<AttendanceStatus, string>> = {
  absent:
    "group-aria-pressed/toggle:bg-destructive group-aria-pressed/toggle:text-destructive-foreground",
  tardy: "group-aria-pressed/toggle:bg-warning group-aria-pressed/toggle:text-warning-foreground",
};

const outcomeText = {
  saved: "classes.attendance.saved",
  unchecked: "classes.attendance.savedUnchecked",
  queued: "classes.attendance.savedOnDevice",
  notKept: "offline.notKept",
} as const;

export function AttendancePage({ sectionId }: { sectionId: string }) {
  return <Register key={sectionId} of={{ sectionId }} />;
}

/** A group's register (issue 511), for the staff who run it, or the office for a student only it may mark (issue 815). */
export function GroupAttendancePage({ groupId }: { groupId: string }) {
  return <Register key={groupId} of={{ groupId }} />;
}

/**
 * Everyone starts as present, so the teacher only taps the exceptions and saves.
 * The save button says how many are marked absent or late, so the count can be checked first.
 */
function Register({ of }: { of: RegisterOf }) {
  const { t } = useTranslation();
  const today = useRegister(of);
  // Unsaved marks stay on the device, so a refresh or a lost tab keeps them (ADR 0003).
  const [draft, setDraft] = useDraft(`attendance:${"groupId" in of ? of.groupId : of.sectionId}`);
  const marks = readMarks(draft, today.data?.date);
  const date = today.data?.date;
  const draftOf = (next: MarksDraft["marks"]) =>
    Object.keys(next).length && date
      ? JSON.stringify({ date, marks: next } satisfies MarksDraft)
      : "";
  const setMarks = (next: MarksDraft["marks"]) => setDraft(draftOf(next));
  // Saved offline and not sent yet: shown until the server has them.
  const waiting = usePendingMarks(of, date);
  // The register shows as saved at once; the save button stays free for the next change.
  const save = useTakeAttendance(of, {
    onSaving: () => setMarks({}),
    onSuccess: (outcome) =>
      toast.add({
        title: t(outcomeText[outcome]),
        // Anything else isn't finished yet, so it gets no tick.
        ...(outcome === "saved" && { type: "success" }),
      }),
    // Refused: the marks go back to unsaved, under any made since, so the teacher can save again.
    onError: (failed) => {
      setDraft((saved) => draftOf({ ...failed, ...readMarks(saved, date) }));
      toast.add({ title: t("classes.attendance.notSaved"), type: "error" });
    },
  });

  // Save tapped while a save was sending: save again, with the marks made since, once it ends.
  const again = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (save.isPending || !again.current) return;
    again.current = false;
    form.current?.requestSubmit();
  }, [save.isPending]);

  const entries = today.data?.entries ?? [];
  const statuses = today.data?.codes ?? [];
  const rowOf = (id: string) => entries.find((e) => e.student.id === id);
  /** Saved, here or on the server. A default waiting to be sent gives way to the server's mark. */
  const savedOf = (id: string) => {
    const status = rowOf(id)?.status;
    const mark = waiting[id];
    return mark && !(mark.byDefault && status) ? mark.status : status;
  };
  /** Choosing the mark shown changes nothing: the server has it, or a waiting save sends it. */
  const settled = (id: string) => {
    const mark = waiting[id];
    return mark ? !mark.byDefault : !rowOf(id)?.unconfirmed;
  };
  const statusOf = (id: string) => marks[id] ?? savedOf(id) ?? "present";
  /**
   * Nobody knows this mark: a save here set it and no reload has confirmed it. The row shows none
   * until one is chosen or loads. While that save and its first reload run, it shows what was sent.
   */
  const unchecked = (id: string) => {
    const unconfirmed = rowOf(id)?.unconfirmed;
    if (!unconfirmed || marks[id] || waiting[id]) return false;
    const reloading = (save.isPending || today.isFetching) && !today.isError && !today.isPaused;
    return unconfirmed === "unchecked" || !reloading;
  };
  // Staff never mark their own child (issue 119): that row has no marks and isn't sent.
  const mine = entries.filter((e) => !e.ownChild);
  const someUnchecked = mine.some((e) => unchecked(e.student.id));
  const exceptions = mine.filter((e) => statusOf(e.student.id) !== "present").length;

  return (
    <PageSection
      title={
        today.data?.name
          ? t("attendance.title", { course: today.data.name })
          : t("classes.attendance.title")
      }
      description={
        today.data &&
        (today.data.taken ? t("classes.attendance.alreadyTaken") : longDate(today.data.date))
      }
      className="max-w-3xl"
    >
      {"groupId" in of && (
        <Link
          to="/groups/$groupId"
          params={{ groupId: of.groupId }}
          className="self-start text-sm text-primary underline"
        >
          {t("attendance.backToGroup")}
        </Link>
      )}
      {!today.data ? (
        today.isError ? (
          <QueryError kind={errorKind(today.error)} onRetry={today.refetch} />
        ) : (
          <ListSkeleton rows={6} />
        )
      ) : today.data.meets === false ? (
        <p className="rounded-xl border border-dashed p-4 text-muted-foreground">
          {t("classes.attendance.notMeeting")}
        </p>
      ) : (
        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            // Queued behind the save still sending, it would wrongly say "saved on this device":
            // it runs once that one ends instead.
            if (save.isPending) {
              again.current = true;
              return;
            }
            save.mutate({
              date: today.data.date,
              // Only what differs from the saved mark, so a register someone else also has open keeps
              // their marks. A student nobody marked goes as a default, which never replaces one.
              entries: mine.flatMap(({ student: { id } }) => {
                const chosen = marks[id];
                if (!chosen)
                  return savedOf(id) ? [] : [{ studentId: id, status: "present", byDefault: true }];
                return chosen === savedOf(id) && settled(id)
                  ? []
                  : [{ studentId: id, status: chosen }];
              }),
            });
          }}
          className="flex flex-col gap-4"
        >
          {/* The reload after a save failed, so these marks may not be the ones the school has. */}
          {(today.isError || someUnchecked) && (
            <QueryError kind={errorKind(today.error)} onRetry={today.refetch} />
          )}
          {mine.some((e) => e.officeMarks) && (
            <p className="text-sm text-muted-foreground">{t("classes.attendance.officePart")}</p>
          )}
          <ul className="flex flex-col divide-y rounded-xl border bg-card">
            {entries.map(({ student, status, ownChild, officeMarks }) => (
              <li
                key={student.id}
                className="@container flex flex-wrap items-center justify-between gap-3 p-3"
              >
                <div>
                  <span className="font-medium" id={`name-${student.id}`}>
                    {personName(student)}
                  </span>
                  {unchecked(student.id) && (
                    <p id={`unchecked-${student.id}`} className="text-sm text-muted-foreground">
                      {t("classes.attendance.notChecked")}
                    </p>
                  )}
                  {/* The one who took it left out their own child, so "present" here isn't saved. */}
                  {today.data.taken && !ownChild && !savedOf(student.id) && (
                    <p className="text-sm text-muted-foreground">
                      {t("classes.attendance.notMarkedYet")}
                    </p>
                  )}
                </div>
                {ownChild ? (
                  <span className="flex flex-col text-sm text-muted-foreground">
                    {status && (
                      <span className="font-medium text-foreground">
                        {t(`classes.attendance.status.${status}`)}
                      </span>
                    )}
                    {t(
                      "groupId" in of && !officeMarks
                        ? "classes.attendance.groupStaffMark"
                        : "classes.attendance.officeMarks",
                    )}
                  </span>
                ) : (
                  <ToggleGroup
                    aria-labelledby={`name-${student.id}`}
                    aria-describedby={unchecked(student.id) ? `unchecked-${student.id}` : undefined}
                    value={unchecked(student.id) ? [] : [statusOf(student.id)]}
                    onValueChange={(v) => {
                      // Tapping the mark already shown gives none: that chooses it too.
                      const next = statuses.find((s) => s === v[0]) ?? statusOf(student.id);
                      setMarks({ ...marks, [student.id]: next });
                    }}
                    variant="outline"
                    size="sm"
                    // Four labelled marks don't fit a phone row, so they sit two by two there.
                    className="grid w-full grid-cols-2 *:justify-start large-text:@max-[15em]:grid-cols-1 sm:flex sm:w-auto"
                  >
                    {statuses.map((s) => (
                      <ToggleGroupItem key={s} value={s}>
                        <IconTile
                          icon={attendanceIcon[s]}
                          size="sm"
                          className={`size-5 rounded-full ${markTone[s] ?? ""}`}
                        />
                        {t(`classes.attendance.status.${s}`)}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                )}
              </li>
            ))}
          </ul>
          {mine.length > 0 && (
            <div className="sticky bottom-[calc(var(--phone-bar,0px)+1rem)] flex justify-end">
              <Button type="submit" size="lg">
                {someUnchecked
                  ? t("classes.attendance.saveChosen")
                  : exceptions === 0
                    ? t("classes.attendance.saveAllPresent")
                    : t("classes.attendance.save", { count: exceptions })}
              </Button>
            </div>
          )}
        </form>
      )}
    </PageSection>
  );
}

/** Unsaved marks and the day they were made for, as kept on the device. */
const MarksDraft = z.object({ date: z.string(), marks: z.record(z.string(), AttendanceStatus) });
type MarksDraft = z.infer<typeof MarksDraft>;

/** The draft's marks, if they were made on the day the register is for. */
function readMarks(draft: string, date: string | undefined): MarksDraft["marks"] {
  if (!draft || !date) return {};
  try {
    const parsed = MarksDraft.safeParse(JSON.parse(draft));
    return parsed.success && parsed.data.date === date ? parsed.data.marks : {};
  } catch {
    return {};
  }
}
