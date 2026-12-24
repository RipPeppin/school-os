import { errorKind, holds, type PersonId, type StudentDetail } from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { MailIcon, PhoneIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback } from "@school-os/ui/components/avatar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@school-os/ui/components/breadcrumb";
import { Button } from "@school-os/ui/components/button";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { gradeName, initials, personName } from "@school-os/ui/lib/format";
import { messageIcon } from "@school-os/ui/lib/icons";

import { useMe, useStudent } from "../hooks.ts";
import { Leaving } from "./student-leaving.tsx";
import { NoContact } from "./student-no-contact.tsx";
import { listMemory, StudentList } from "./student-parts.tsx";

/** One student: parents, brothers and sisters, and classes (issue 946). */
export function StudentPage({ studentId }: { studentId: PersonId }) {
  const { t } = useTranslation();
  const allowed = holds(useMe().person, "managePeople");
  const student = useStudent(studentId, allowed);
  if (allowed && student.data) return <Student student={student.data} />;
  const kind = student.isError ? errorKind(student.error) : undefined;
  return (
    <Page width="narrow">
      <PageHeader title={t("students.title")} />
      {!allowed || kind === "forbidden" ? (
        <p className="text-muted-foreground">{t("students.notAllowed")}</p>
      ) : kind === "notFound" ? (
        <p className="text-muted-foreground">{t("students.notFound")}</p>
      ) : student.isError ? (
        <QueryError kind={errorKind(student.error)} onRetry={student.refetch} />
      ) : (
        <ListSkeleton rows={5} />
      )}
    </Page>
  );
}

function Student({ student: s }: { student: StudentDetail }) {
  const { t } = useTranslation();
  const chevron = "rtl:[&>svg]:rotate-180";
  return (
    <Page width="narrow">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link to="/students" search={{ view: listMemory.view }} />}>
              {t("students.title")}
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className={chevron} />
          {s.left && (
            <>
              <BreadcrumbItem>
                <BreadcrumbLink render={<Link to="/students" search={{ view: "left" }} />}>
                  {t("students.leftSchool")}
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className={chevron} />
            </>
          )}
          <BreadcrumbItem>
            <BreadcrumbPage>
              <bdi>{personName(s)}</bdi>
            </BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <PageHeader
        title={personName(s)}
        {...(s.gradeLevel !== undefined && { description: gradeName(s.gradeLevel) })}
        actions={
          s.messageSectionId && (
            <Button
              variant="outline"
              render={
                <Link
                  to="/inbox"
                  search={{ compose: true, section: s.messageSectionId, student: s.id }}
                />
              }
            >
              <messageIcon.message data-icon="inline-start" aria-hidden="true" />
              {t("students.message")}
            </Button>
          )
        }
      />
      <Leaving key={s.id} student={s}>
        <PageSection title={t("students.parents")}>
          {s.households.length === 0 && (
            <p className="text-muted-foreground">{t("students.noParents")}</p>
          )}
          <div className="flex flex-col gap-3">
            {s.households.map((household, i) => (
              <ul
                key={household[0]?.id}
                aria-label={
                  s.households.length > 1
                    ? t("students.household", { n: i + 1, count: s.households.length })
                    : t("students.parents")
                }
                className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card"
              >
                {household.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 p-3 sm:px-4">
                    <Avatar aria-hidden="true">
                      <AvatarFallback>{initials(p)}</AvatarFallback>
                    </Avatar>
                    <div className="flex min-w-0 flex-1 flex-col wrap-anywhere">
                      <span className="font-medium">
                        <bdi>{personName(p)}</bdi>
                      </span>
                      {p.phone && (
                        <Contact href={`tel:${p.phone}`} icon={PhoneIcon} text={p.phone} />
                      )}
                      {p.email && (
                        <Contact href={`mailto:${p.email}`} icon={MailIcon} text={p.email} />
                      )}
                      <NoContact guardian={p} student={s} />
                    </div>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </PageSection>
        {s.siblings.length > 0 && (
          <PageSection title={t("students.siblings")}>
            <StudentList students={s.siblings} more={() => []} />
          </PageSection>
        )}
        <PageSection
          title={s.left && s.lastDay ? t("students.classesUntilThen") : t("students.classes")}
        >
          {s.classes.length === 0 ? (
            <p className="text-muted-foreground">{t("students.noClasses")}</p>
          ) : (
            <ul className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
              {s.classes.map((c) => (
                <li key={c.id} className="flex flex-col p-3 sm:px-4">
                  <span className="font-medium">
                    <bdi>{c.courseName}</bdi>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {c.teachers.map((teacher, i) => (
                      <span key={teacher.id}>
                        {i > 0 && " · "}
                        <bdi>{personName(teacher)}</bdi>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </PageSection>
      </Leaving>
    </Page>
  );
}

function Contact({
  href,
  icon: Icon,
  text,
}: {
  href: string;
  icon: typeof PhoneIcon;
  text: string;
}) {
  return (
    <a
      href={href}
      className="flex min-h-11 w-fit items-center gap-2 text-sm text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring sm:min-h-6"
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <bdi dir="ltr">{text}</bdi>
    </a>
  );
}
