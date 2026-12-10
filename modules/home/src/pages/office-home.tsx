import { Link } from "@tanstack/react-router";
import { DownloadIcon, ExternalLinkIcon, PhoneIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "@school-os/ui/lib/utils";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { Button, buttonVariants } from "@school-os/ui/components/button";
import { Input } from "@school-os/ui/components/input";
import { toast } from "@school-os/ui/components/toast";
import type { AttendanceRecord } from "@school-os/contract";
import { Alert, AlertDescription, AlertTitle } from "@school-os/ui/components/alert";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { messageIcon, statusIcon } from "@school-os/ui/lib/icons";

import {
  addDays,
  firstName,
  gradeName,
  greetingKey,
  longDate,
  personName,
} from "@school-os/ui/lib/format";
import { canAnnounce } from "@school-os/contract";
import { AnnouncementList } from "../widgets/announcement-list.tsx";
import { NewAnnouncementButton } from "../widgets/announcement-form.tsx";
import { UpcomingEvents } from "../widgets/upcoming-events.tsx";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import {
  useAbsencesToday,
  useAnnouncements,
  useCorrectAttendance,
  useEvents,
  useFetchRegister,
  useLatestAlert,
  useMe,
} from "../hooks.ts";

/**
 * The office starts the day with absences: unexplained ones first, each with the
 * family's phone and a message button, so nobody hunts for a number.
 */
export function OfficeHome() {
  const { t } = useTranslation();
  const me = useMe();
  const billingOnly = !me.person.permissions.some((p) => p !== "billing");
  const principal = me.person.permissions.includes("principal");
  const latest = useLatestAlert(principal).data;
  // An emergency sent today stays open until the principal sends "All clear".
  const open = latest && latest.template !== "allClear" && latest.sentAt.startsWith(me.today);
  return (
    <Page>
      <PageHeader
        title={t(greetingKey(), { name: firstName(me.person) })}
        description={longDate(me.today)}
        actions={
          principal && (
            <Link to="/alerts" className={buttonVariants({ variant: "destructive" })}>
              <messageIcon.urgent data-icon="inline-start" />
              {t("alerts.homeButton")}
            </Link>
          )
        }
      />
      {open && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive bg-card p-4">
          <statusIcon.destructive className="size-5 shrink-0 text-destructive" aria-hidden />
          <p dir="auto" className="min-w-0 flex-1">
            {t("alerts.stillOpen", { message: latest.message })}
          </p>
          <Link
            to="/alerts"
            search={{ template: "allClear" }}
            className={buttonVariants({ variant: "outline" })}
          >
            {t("alerts.writeAllClear")}
          </Link>
        </div>
      )}
      {billingOnly ? (
        <>
          <BillingNotice tool={me.school.billingTool} />
          <SchoolNews className="lg:grid-cols-2" />
        </>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Absences />
          <SchoolNews />
        </div>
      )}
    </Page>
  );
}

function Absences() {
  const { t } = useTranslation();
  const absences = useAbsencesToday();
  const unexplained = absences.data?.filter((a) => !a.record.reason) ?? [];
  return (
    <PageSection
      title={t("home.office.absences")}
      actions={<ExportRegister />}
      description={
        absences.data &&
        t("home.office.absenceSummary", {
          total: absences.data.length,
          unexplained: unexplained.length,
        })
      }
    >
      {!absences.data ? (
        <ListSkeleton rows={4} />
      ) : absences.data.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <statusIcon.success className="size-4 text-success" aria-hidden />
          {t("home.office.everyoneHere")}
        </p>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {absences.data.map(({ record, student, guardians }) => {
            const contact = guardians.find((g) => g.phone);
            return (
              <li key={record.id} className="flex flex-wrap items-center gap-3 p-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{personName(student)}</span>
                  <span className="truncate text-sm text-muted-foreground">
                    {gradeName(student.gradeLevel ?? 0)}
                    {record.reason ? ` · ${record.reason}` : ""}
                  </span>
                </span>
                <Badge
                  variant={
                    record.reason ? "info" : record.status === "tardy" ? "warning" : "destructive"
                  }
                >
                  {record.reason
                    ? t("home.office.explained")
                    : t(`attendance.status.${record.status}`)}
                </Badge>
                {!record.reason && (
                  <span className="flex gap-1">
                    {contact?.phone && (
                      <a
                        href={`tel:${contact.phone}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                        aria-label={t("home.office.call", {
                          name: personName(contact),
                        })}
                      >
                        <PhoneIcon />
                        <span className="max-sm:sr-only">{contact.phone}</span>
                      </a>
                    )}
                    <ReasonForm record={record} name={personName(student)} />
                    <Link
                      to="/inbox"
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                      })}
                      aria-label={t("home.office.messageFamily", {
                        name: personName(student),
                      })}
                    >
                      <messageIcon.message />
                    </Link>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </PageSection>
  );
}

/** Records why a student is away; the server keeps the change in the audit log. */
function ReasonForm({ record, name }: { record: AttendanceRecord; name: string }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  const correct = useCorrectAttendance({
    onSuccess: () => toast.add({ title: t("home.office.reasonSaved") }),
    onError: () => toast.add({ title: t("home.office.reasonNotSaved"), type: "error" }),
  });
  return (
    <form
      className="flex gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!reason.trim()) return;
        correct.mutate({
          studentId: record.studentId,
          date: record.date,
          sectionId: record.sectionId,
          status: record.status,
          reason: reason.trim(),
        });
      }}
    >
      <Input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={t("home.office.reason")}
        aria-label={t("home.office.reasonFor", { name })}
        maxLength={500}
        className="h-8 w-36"
        required
      />
      <Button type="submit" variant="outline" size="sm" disabled={correct.isPending}>
        {t("home.office.saveReason")}
      </Button>
    </form>
  );
}

/** Downloads this school year's daily register as a CSV file, the legal record. */
function ExportRegister() {
  const { t } = useTranslation();
  const me = useMe();
  const fetchRegister = useFetchRegister();
  const [busy, setBusy] = useState(false);
  const from = me.school.gradingPeriods[0]?.startsOn ?? me.today;
  const download = async () => {
    setBusy(true);
    try {
      const rows = await fetchRegister(from, me.today);
      const cell = (v: string) => `"${v.replaceAll('"', '""')}"`;
      const csv = [
        ["date", "student_id", "family_name", "given_name", "status", "reason"],
        ...rows.map(({ record, student }) => [
          record.date,
          student.id,
          student.familyName,
          student.givenName,
          record.status,
          record.reason ?? "",
        ]),
      ]
        .map((r) => r.map(cell).join(","))
        .join("\r\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `attendance-register-${from}-${me.today}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.add({ title: t("home.office.exportFailed"), type: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="outline" size="sm" onClick={() => void download()} disabled={busy}>
      <DownloadIcon aria-hidden />
      {t("home.office.exportRegister")}
    </Button>
  );
}

function BillingNotice({ tool }: { tool: { name: string; url: string } | undefined }) {
  const { t } = useTranslation();
  return (
    <Alert>
      <statusIcon.info aria-hidden />
      <AlertTitle>{t("home.billing.title")}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3 [&_a]:text-foreground [&_a]:no-underline">
        {t("home.billing.detail")}
        {tool && (
          <a
            href={tool.url}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {t("home.billing.open", { name: tool.name })}
            <ExternalLinkIcon data-icon="inline-end" aria-hidden />
          </a>
        )}
      </AlertDescription>
    </Alert>
  );
}

function SchoolNews({ className }: { className?: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const announcements = useAnnouncements();
  const events = useEvents(me.today, addDays(me.today, 21));
  return (
    <div className={cn("grid grid-cols-1 content-start gap-8", className)}>
      <PageSection
        title={t("home.announcements")}
        actions={canAnnounce(me.person, { scope: "school" }) && <NewAnnouncementButton />}
      >
        {announcements.data ? (
          <AnnouncementList items={announcements.data} today={me.today} />
        ) : (
          <ListSkeleton />
        )}
      </PageSection>
      <PageSection title={t("home.comingUp")}>
        {events.data ? <UpcomingEvents events={events.data} /> : <ListSkeleton />}
      </PageSection>
    </div>
  );
}
