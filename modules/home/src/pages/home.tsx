import { lazy } from "react";
import type { Person } from "@school-os/contract";
import { useMe } from "../hooks.ts";

// Each role's home is its own chunk, so a parent's phone never downloads the office screens.
const ParentHome = lazy(() => import("./parent-home.tsx").then((m) => ({ default: m.ParentHome })));
const StudentHome = lazy(() =>
  import("./student-home.tsx").then((m) => ({ default: m.StudentHome })),
);
const K5Home = lazy(() => import("./k5-home.tsx").then((m) => ({ default: m.K5Home })));
const TeacherHome = lazy(() =>
  import("./teacher-home.tsx").then((m) => ({ default: m.TeacherHome })),
);
const OfficeHome = lazy(() => import("./office-home.tsx").then((m) => ({ default: m.OfficeHome })));

/** Kindergarten to 5th grade get the simpler student home. */
export const isK5 = (person: Person) => person.role === "student" && (person.gradeLevel ?? 0) <= 5;

/**
 * Each person opens to what needs their attention now (docs/features.md, "Home screen per role").
 * `studentId` is the child a parent picked with the switcher.
 */
export function HomePage({ studentId }: { studentId?: string | undefined }) {
  const { person } = useMe();
  if (person.role === "parent") return <ParentHome studentId={studentId} />;
  if (person.role === "student") return isK5(person) ? <K5Home /> : <StudentHome />;
  if (person.role === "teacher") return <TeacherHome />;
  return <OfficeHome />;
}
