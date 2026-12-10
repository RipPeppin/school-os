import * as z from "zod";
import { DueDate } from "../assignments.ts";
import { BySection, ByStudent, api, id } from "../procedure.ts";
import {
  Category,
  GradingRules,
  GradingSettings,
  LineItem,
  Person,
  PersonId,
  Result,
  ResultStatus,
  Section,
  SectionId,
} from "../schemas.ts";

/** A student's standing in one class this grading period. */
export const ClassGrade = z.object({
  section: Section,
  teacherNames: z.array(z.string()),
  /** Null until the first graded result. Never show a missing grade as 0. */
  percent: z.number().nullable(),
  letter: z.string().nullable(),
  missingCount: z.number().int(),
  /** The class's late and missing rules, so a score shows as it counts (`countedScore`). */
  rules: GradingRules,
  /** The student's own due dates (`ownDueDates`), which the late penalty counts from. */
  dueDates: z.array(DueDate),
  /** Most recent graded results, newest first. */
  recent: z.array(z.object({ lineItem: LineItem, result: Result })),
});

export type ClassGrade = z.infer<typeof ClassGrade>;

export const gradebookProcedures = {
  studentGrades: api
    .route({
      method: "GET",
      path: "/students/{studentId}/grades",
      summary:
        "A student's grade in each class for a grading period (today's by default); students and parents see posted work only",
    })
    .errors({ FORBIDDEN: {} })
    .input(ByStudent.extend({ gradingPeriodId: id.optional() }))
    .output(z.array(ClassGrade)),
  section: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/gradebook",
      summary:
        "A class's gradebook for a grading period (today's by default): categories, work, students, results and each student's average",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(BySection.extend({ gradingPeriodId: id.optional() }))
    .output(
      z.object({
        section: Section,
        categories: z.array(Category),
        rules: GradingRules,
        lineItems: z.array(LineItem),
        students: z.array(Person),
        results: z.array(Result),
        /** Students' own due dates (`ownDueDates`), which the late penalty counts from. */
        dueDates: z.array(DueDate),
        /** Weighted percent per student ID; null when nothing is graded. */
        averages: z.record(z.string(), z.number().nullable()),
        /** The teacher's final grade per student ID, which students and parents see in place of the average (issue 203). */
        overrides: z.record(z.string(), z.number()),
      }),
    ),
  setFinalGrade: api
    .route({
      method: "PUT",
      path: "/sections/{sectionId}/final-grades/{studentId}",
      summary:
        "Set or clear a student's final grade for a grading period (today's by default), shown as their grade; the class's teachers and the principal only; audited",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(
      BySection.extend({
        studentId: PersonId,
        gradingPeriodId: id.optional(),
        /** Null goes back to the calculated grade. */
        percent: z.number().min(0).nullable(),
      }),
    )
    .output(z.object({ percent: z.number().nullable() })),
  setGradingRules: api
    .route({
      method: "PUT",
      path: "/sections/{sectionId}/grading-rules",
      summary:
        "Set a class's late and missing rules and how many low scores each category drops (categories left out keep theirs); the class's teachers and the principal only; audited",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(BySection.extend(GradingSettings.shape))
    .output(GradingSettings),
  setResult: api
    .route({
      method: "PUT",
      path: "/line-items/{lineItemId}/results/{studentId}",
      summary: "Enter or clear one score; the class's teachers and the principal only",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(
      z.object({
        lineItemId: id,
        studentId: PersonId,
        score: z.number().min(0).nullable(),
        status: ResultStatus.optional(),
      }),
    )
    .output(Result),
  trend: api
    .route({
      method: "GET",
      path: "/students/{studentId}/grades/trend",
      summary:
        "A student's grade in each class after each graded piece of work this quarter; students and parents see posted work only",
    })
    .errors({ FORBIDDEN: {} })
    .input(ByStudent)
    .output(
      z.array(
        z.object({
          sectionId: SectionId,
          points: z.array(z.object({ date: z.string(), percent: z.number() })),
        }),
      ),
    ),
  glance: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/glance",
      summary: "Class at a glance: grade spread, who is falling behind, and the hardest work",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(BySection)
    .output(
      z.object({
        section: Section,
        distribution: z.array(z.object({ letter: z.string(), count: z.number().int() })),
        struggling: z.array(
          z.object({
            student: Person,
            percent: z.number().nullable(),
            missing: z.number().int(),
          }),
        ),
        hardest: z.array(z.object({ lineItem: LineItem, averagePercent: z.number() })),
        missingByItem: z.array(z.object({ lineItem: LineItem, missing: z.number().int() })),
      }),
    ),
};
