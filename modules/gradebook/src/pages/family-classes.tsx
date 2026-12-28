import { useNavigate } from "@tanstack/react-router";
import { type ClassGrade, errorKind, hasRole, mayInSomeClass, periodOn } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { ChildSwitcher, GradeList } from "@school-os/module-home";
import { Alert, AlertDescription, AlertTitle } from "@school-os/ui/components/alert";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { firstName, longDate } from "@school-os/ui/lib/format";
import { statusIcon } from "@school-os/ui/lib/icons";

import { useMe, useStudentGrades } from "../hooks.ts";

/** Lowest grade first. A class with no grade yet is not a low one, so it goes last. */
const lowestFirst = (a: ClassGrade, b: ClassGrade) =>
  (a.percent ?? Number.MAX_VALUE) - (b.percent ?? Number.MAX_VALUE);

/**
 * Classes for a student, or a parent's child (?student=): the ones with missing work first (issue
 * 800). Only for the students `core.me` gives them (themself, or their own children).
 */
export function FamilyClassesPage({ studentId }: { studentId?: string | undefined }) {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  const student = me.students.find((s) => s.id === studentId) ?? me.students[0];
  if (!student)
    return (
      <Page width="narrow">
        <PageHeader title={t("nav.classes")} />
        <p className="text-muted-foreground">
          {hasRole(me.person, "parent") ? t("home.parent.noChildren") : t("classes.family.none")}
        </p>
      </Page>
    );
  const own = hasRole(me.person, "student");
  return (
    <Page width="narrow">
      <PageHeader
        title={
          own ? t("classes.title") : t("classes.family.titleChild", { name: firstName(student) })
        }
        description={periodOn(me.school.gradingPeriods, me.today)?.name}
      />
      <ChildSwitcher
        students={me.students}
        // Staff who are also parents go back to their own classes from here.
        own={!own && mayInSomeClass(me.person, "viewStudents") ? t("classes.title") : undefined}
        value={student.id}
        onChange={(id) =>
          void navigate({ to: "/classes", search: id === "own" ? {} : { student: id } })
        }
      />
      {student.left && (
        <Alert>
          <statusIcon.info aria-hidden="true" />
          <AlertTitle>
            {own
              ? t("classes.grades.leftSelf")
              : t("classes.grades.leftChild", { name: firstName(student) })}
          </AlertTitle>
          <AlertDescription>
            {student.lastDay &&
              `${t("classes.people.lastDay", { date: longDate(student.lastDay) })}. `}
            {t("classes.grades.leftDetail")}
          </AlertDescription>
        </Alert>
      )}
      <ClassGroups key={student.id} studentId={student.id} />
    </Page>
  );
}

function ClassGroups({ studentId }: { studentId: string }) {
  const { t } = useTranslation();
  const grades = useStudentGrades(studentId);
  if (!grades.data)
    return grades.isError ? (
      <QueryError kind={errorKind(grades.error)} onRetry={grades.refetch} />
    ) : (
      <ListSkeleton rows={6} />
    );
  if (grades.data.length === 0)
    return <p className="text-muted-foreground">{t("classes.family.none")}</p>;
  const sorted = grades.data.toSorted(lowestFirst);
  return [
    { title: t("classes.family.missingWork"), classes: sorted.filter((g) => g.missingCount > 0) },
    { title: t("classes.family.allIn"), classes: sorted.filter((g) => g.missingCount === 0) },
  ].map(
    ({ title, classes }) =>
      classes.length > 0 && (
        <PageSection key={title} title={title}>
          <GradeList grades={classes} studentId={studentId} />
        </PageSection>
      ),
  );
}
