import { useId, useRef, useState } from "react";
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
import { Field, FieldError, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";

import { type CoverEntry, errorKind, holds } from "@school-os/contract";
import { useFormat } from "../format.ts";
import {
  useAllSections,
  useCovers,
  useGrantCover,
  useMe,
  useTakeCoverBack,
  useTeachers,
} from "../hooks.ts";

type Option = { value: string; label: string };

/**
 * Principal and office give a substitute a class's roster and register for some days (issue 121),
 * see who covers what, and take it back (issue 732).
 */
export function CoverPage() {
  const { t } = useTranslation();
  const allowed = holds(useMe().person, "grantCover");
  const covers = useCovers(allowed);
  // The refused list says so before `me` does. The tools go with it, so nothing chosen or said in
  // them stays, or comes back if access returns.
  if (allowed && !(covers.isError && errorKind(covers.error) === "forbidden"))
    return <CoverTools />;
  return (
    <Page width="narrow">
      <PageHeader title={t("cover.title")} />
      <p className="text-muted-foreground">{t("cover.notAllowed")}</p>
    </Page>
  );
}

function CoverTools() {
  const { t } = useTranslation();
  const { personName, shortDate } = useFormat();
  const me = useMe();
  const sections = useAllSections(true);
  const teachers = useTeachers(true);
  const grant = useGrantCover();
  const [sectionId, setSectionId] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [startsOn, setStartsOn] = useState(me.today);
  const [endsOn, setEndsOn] = useState(me.today);
  const [done, setDone] = useState("");
  // What the list last did. Each result clears the other, so two never contradict each other.
  const [listDone, setListDone] = useState<ListResult | null>(null);

  const sectionOptions = (sections.data ?? []).map((s) => ({
    value: s.id,
    label: t("cover.sectionOption", { course: s.courseName, room: s.room }),
  }));
  const teacherOptions = (teachers.data ?? []).map((p) => ({ value: p.id, label: personName(p) }));
  const backwards = endsOn < startsOn;
  const loadingForm = sections.isPending || teachers.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sectionId || !teacherId || backwards) return;
    setDone("");
    setListDone(null);
    grant.mutate(
      { sectionId, teacherId, startsOn, endsOn },
      {
        onSuccess: () =>
          setDone(
            t("cover.granted", {
              teacher: teacherOptions.find((o) => o.value === teacherId)?.label,
              course: sections.data?.find((s) => s.id === sectionId)?.courseName,
              startsOn: shortDate(startsOn),
              endsOn: shortDate(endsOn),
            }),
          ),
      },
    );
  };

  return (
    <Page width="narrow">
      <PageHeader title={t("cover.title")} description={t("cover.description")} />
      {loadingForm && <ListSkeleton rows={4} announce />}
      {(sections.isError || teachers.isError) && <ErrorText>{t("cover.failed")}</ErrorText>}
      {sections.data && teachers.data && (
        <form onSubmit={submit} className="flex flex-col gap-6">
          <FieldGroup>
            <Choice
              label={t("cover.section")}
              options={sectionOptions}
              value={sectionId}
              onChange={setSectionId}
            />
            <Choice
              label={t("cover.teacher")}
              options={teacherOptions}
              value={teacherId}
              onChange={setTeacherId}
            />
            <Field>
              <FieldLabel htmlFor="cover-starts">{t("cover.startsOn")}</FieldLabel>
              <Input
                id="cover-starts"
                type="date"
                required
                value={startsOn}
                onChange={(e) => setStartsOn(e.target.value)}
              />
            </Field>
            <Field data-invalid={backwards || undefined}>
              <FieldLabel htmlFor="cover-ends">{t("cover.endsOn")}</FieldLabel>
              <Input
                id="cover-ends"
                type="date"
                required
                min={startsOn}
                value={endsOn}
                aria-invalid={backwards || undefined}
                aria-describedby={backwards ? "cover-ends-error" : undefined}
                onChange={(e) => setEndsOn(e.target.value)}
              />
              {backwards && (
                <FieldError id="cover-ends-error">{t("cover.endsBeforeStart")}</FieldError>
              )}
            </Field>
          </FieldGroup>
          <div>
            <Button
              type="submit"
              disabled={grant.isPending || !sectionId || !teacherId || backwards}
            >
              {t("cover.submit")}
            </Button>
          </div>
          <div aria-live="polite" className="text-sm empty:hidden">
            {done && <p>{done}</p>}
            {grant.isError && <p className="text-destructive">{t("cover.grantFailed")}</p>}
          </div>
        </form>
      )}
      {/* Below the form, and only once it shows, so the list never moves it. */}
      {!loadingForm && (
        <CoverList
          done={listDone}
          onDone={(result) => {
            setDone("");
            setListDone(result);
          }}
        />
      )}
    </Page>
  );
}

/** What taking `entry` back did. */
type ListResult = { message: string; entry: CoverEntry };

/** Cover running today or still to come, each with a way to take it back. */
function CoverList({
  done,
  onDone,
}: {
  done: ListResult | null;
  onDone: (result: ListResult | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const { personName, coverDays } = useFormat();
  const covers = useCovers(true);
  const takeBack = useTakeCoverBack();
  const [asked, setAsked] = useState<CoverEntry | null>(null);
  const [open, setOpen] = useState(false);
  const doneRef = useRef<HTMLParagraphElement>(null);
  // isPending lags a render, so a double-click would send twice; this flag doesn't.
  const sending = useRef(false);

  const words = (c: CoverEntry) => ({
    teacher: personName(c.teacher),
    course: c.courseName,
    days: coverDays(c),
  });
  /**
   * The same teacher can hold the same class through a second grant, which taking one back leaves.
   * Read from the list as it is now, and not said when the list couldn't be refreshed.
   */
  const staysAfter = (entry: CoverEntry) => {
    if (!covers.isSuccess || covers.isPaused) return "";
    const others = covers.data.filter(
      (c) =>
        c.id !== entry.id && c.sectionId === entry.sectionId && c.teacher.id === entry.teacher.id,
    );
    if (!others.length) return "";
    return t("cover.others", {
      teacher: personName(entry.teacher),
      days: new Intl.ListFormat(i18n.language).format(others.map(coverDays)),
    });
  };
  const stays = asked && staysAfter(asked);

  const confirm = (entry: CoverEntry) => {
    if (sending.current) return;
    sending.current = true;
    takeBack.mutate(
      { id: entry.id },
      {
        onSuccess: ({ takenBack }) => {
          onDone({
            message: takenBack ? t("cover.takenBack", words(entry)) : t("cover.alreadyOver"),
            entry,
          });
          setOpen(false);
        },
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  };

  return (
    <PageSection title={t("cover.list")} description={t("cover.listHelp")}>
      {/* Takes the focus when a row goes, so it is read out and the next Tab reaches the list. */}
      {done && (
        <p ref={doneRef} tabIndex={-1} className="text-sm outline-none">
          {[done.message, staysAfter(done.entry)].filter(Boolean).join(" ")}
        </p>
      )}
      {covers.isPending && !covers.isFetched && <ListSkeleton announce />}
      {/* The list from before a failed refresh may be wrong, so the error replaces it. */}
      {covers.isError && <QueryError kind={errorKind(covers.error)} onRetry={covers.refetch} />}
      {covers.isSuccess && covers.data.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("cover.none")}</p>
      )}
      {covers.isSuccess && covers.data.length > 0 && (
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {covers.data.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="font-medium">
                  {t("cover.sectionOption", { course: c.courseName, room: c.room })}
                </p>
                <p className="text-sm">
                  {t("cover.entry", { teacher: personName(c.teacher), days: coverDays(c) })}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("cover.arrangedBy", { name: personName(c.grantedBy) })}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-label={t("cover.takeBackOne", words(c))}
                onClick={() => {
                  // An old result would take the focus back from this button on "Keep cover".
                  onDone(null);
                  takeBack.reset();
                  setAsked(c);
                  setOpen(true);
                }}
              >
                {t("cover.takeBack")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {/* It stays open while it takes cover back. */}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!sending.current) setOpen(next);
        }}
      >
        {asked && (
          <DialogContent finalFocus={() => doneRef.current}>
            <DialogHeader>
              <DialogTitle>{t("cover.confirmTitle", { course: asked.courseName })}</DialogTitle>
              <DialogDescription>
                {t("cover.entry", { teacher: personName(asked.teacher), days: coverDays(asked) })}
              </DialogDescription>
            </DialogHeader>
            <p>{t("cover.confirmBody", { teacher: personName(asked.teacher) })}</p>
            {stays && <p className="font-medium">{stays}</p>}
            {takeBack.isError && <ErrorText>{t("cover.takeBackFailed")}</ErrorText>}
            <DialogFooter>
              <Button
                variant="outline"
                disabled={takeBack.isPending}
                onClick={() => setOpen(false)}
              >
                {t("cover.keep")}
              </Button>
              <Button variant="danger" disabled={takeBack.isPending} onClick={() => confirm(asked)}>
                {t("cover.takeBack")}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </PageSection>
  );
}

function Choice(props: {
  label: string;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
      <Select
        items={props.options}
        value={props.value || null}
        onValueChange={(v) => props.onChange(typeof v === "string" ? v : "")}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {props.options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
