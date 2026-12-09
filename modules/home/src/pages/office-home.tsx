import { Link } from "@tanstack/react-router";
import { CheckCircle2Icon, MessageSquareIcon, PhoneIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { buttonVariants } from "@school-os/ui/components/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@school-os/ui/components/empty";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";

import {
  addDays,
  firstName,
  gradeName,
  greetingKey,
  longDate,
  personName,
} from "@school-os/ui/lib/format";
import { AnnouncementList } from "../widgets/announcement-list.tsx";
import { UpcomingEvents } from "../widgets/upcoming-events.tsx";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { useAbsencesToday, useAnnouncements, useEvents, useMe } from "../hooks.ts";

/**
 * The office starts the day with absences: unexplained ones first, each with the
 * family's phone and a message button, so nobody hunts for a number.
 */
export function OfficeHome() {
  const { t } = useTranslation();
  const me = useMe();
  const billingOnly = !me.person.permissions.some((p) => p !== "billing");
  // shortcut: the principal's emergency-alert button and "still open" banner come with the alerts screen (PR 7).
  return (
    <Page>
      <PageHeader
        title={t(greetingKey(), { name: firstName(me.person) })}
        description={longDate(me.today)}
      />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[3fr_2fr]">
        {billingOnly ? <BillingNotice /> : <Absences />}
        <SchoolNews />
      </div>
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
          <CheckCircle2Icon className="size-4 text-success" aria-hidden />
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
                    record.reason
                      ? "secondary"
                      : record.status === "tardy"
                        ? "warning"
                        : "destructive"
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
                      <MessageSquareIcon />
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

function BillingNotice() {
  const { t } = useTranslation();
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyTitle>{t("home.billing.title")}</EmptyTitle>
        <EmptyDescription>{t("home.billing.detail")}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function SchoolNews() {
  const { t } = useTranslation();
  const me = useMe();
  const announcements = useAnnouncements();
  const events = useEvents(me.today, addDays(me.today, 21));
  return (
    <div className="flex flex-col gap-8">
      <PageSection title={t("home.announcements")}>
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
