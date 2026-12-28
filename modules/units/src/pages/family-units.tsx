import { Link, useNavigate } from "@tanstack/react-router";
import { hasRole, type Section } from "@school-os/contract";
import { BookOpenIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@school-os/ui/components/empty";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageHeader, PageSection } from "@school-os/ui/components/page";
import { firstName } from "@school-os/ui/lib/format";
import { ChildSwitcher } from "@school-os/module-home";

import { useMe, useStudentSections, useUnits } from "../hooks.ts";
import { SyllabusView } from "./syllabus.tsx";
import { useSourceTarget } from "@school-os/ui/lib/source-target";
import { UnitView } from "./unit-view.tsx";

/** Units for a student, or a parent's child (?student=), one class at a time (?class=). */
export function FamilyUnitsPage({
  studentId: wanted,
  classId,
}: {
  studentId?: string | undefined;
  classId?: string | undefined;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  const student = me.students.find((s) => s.id === wanted) ?? me.students[0];
  if (!student)
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("units.titleSelf")} />
        <p className="text-muted-foreground">
          {hasRole(me.person, "parent") ? t("home.parent.noChildren") : t("units.notAllowed")}
        </p>
      </div>
    );
  const isParent = !hasRole(me.person, "student");
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={
          isParent ? t("units.titleChild", { name: firstName(student) }) : t("units.titleSelf")
        }
      />
      <ChildSwitcher
        students={me.students}
        value={student.id}
        onChange={(id) => void navigate({ to: "/units", search: { student: id } })}
      />
      {student.left ? (
        <p className="text-muted-foreground">
          {isParent ? t("units.leftChild", { name: firstName(student) }) : t("units.leftSelf")}{" "}
          <Link
            to="/classes"
            search={{ student: isParent ? student.id : undefined }}
            className="underline underline-offset-4"
          >
            {t("units.seeGrades")}
          </Link>
        </p>
      ) : (
        <Classes
          key={student.id}
          studentId={student.id}
          selected={classId}
          childId={isParent ? student.id : undefined}
        />
      )}
    </div>
  );
}

function Classes({
  studentId,
  selected,
  childId,
}: {
  studentId: string;
  selected: string | undefined;
  /** Set for a parent, so links keep the child. */
  childId: string | undefined;
}) {
  const { t } = useTranslation();
  const sections = useStudentSections(studentId);
  if (sections.isError) return <p role="alert">{t("units.loadFailed")}</p>;
  if (!sections.data) return <ListSkeleton rows={5} />;
  const current = sections.data.find((s) => s.id === selected) ?? sections.data[0];
  if (!current) return <p className="text-muted-foreground">{t("units.noClasses")}</p>;
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_2fr]">
      <PageSection title={t("units.classes")}>
        <ul className="flex flex-col gap-2">
          {sections.data.map((s) => (
            <li key={s.id}>
              <Link
                to="/units"
                search={{ student: childId, class: s.id }}
                aria-current={s.id === current.id ? "true" : undefined}
                className="flex rounded-xl border bg-card p-3 font-medium outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring aria-[current]:border-primary aria-[current]:ring-1 aria-[current]:ring-primary"
              >
                <span dir="auto">{s.courseName}</span>
              </Link>
            </li>
          ))}
        </ul>
      </PageSection>
      <ClassUnits section={current} childId={childId} />
    </div>
  );
}

function ClassUnits({ section, childId }: { section: Section; childId: string | undefined }) {
  const { t } = useTranslation();
  const units = useUnits(section.id);
  const target = useSourceTarget();
  return (
    <PageSection title={section.courseName}>
      <section aria-labelledby="syllabus" className="flex flex-col gap-2">
        <h3 {...target("syllabus")} className="font-heading text-lg font-bold">
          {t("units.syllabus.title")}
        </h3>
        <SyllabusView sectionId={section.id} />
      </section>
      {units.isError ? (
        <p role="alert">{t("units.loadFailed")}</p>
      ) : !units.data ? (
        <ListSkeleton rows={3} />
      ) : units.data.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BookOpenIcon />
            </EmptyMedia>
            <EmptyTitle>{t("units.none")}</EmptyTitle>
            <EmptyDescription>{t("units.noneFamily")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-4">
          {units.data.map((unit) => (
            <UnitView key={unit.id} unit={unit} reader={{ kind: "family", studentId: childId }} />
          ))}
        </div>
      )}
    </PageSection>
  );
}
