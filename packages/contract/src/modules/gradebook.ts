import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { BySection, ByStudent, api, id } from "../procedure.ts";
import { Id, IsoDateTime, SchoolScoped } from "../record.ts";
import { Person, PersonId, Section, SectionId, WorkKind } from "../schemas.ts";

/** A class's late and missing rules (issue 204). Both 0 by default: missing work counts as zero. */
export const GradingRules = z.object({
  /** Percent of the points possible taken off for each day (or part day) work came in late. */
  latePercentPerDay: z.number().min(0).max(100),
  /** Percent of the points possible that missing work with no score counts as. */
  missingPercent: z.number().min(0).max(100),
});

/** A class's grading settings as the audit record keeps them. */
export const GradingSettings = GradingRules.extend({
  /** How many lowest scores each category drops, by category ID. */
  dropLowest: z.record(z.string(), z.number().int().min(0).max(50)),
  /** The class's categories, in order; entries from before issue 861 have none. */
  categories: z.array(z.object({ id: Id, name: z.string(), weight: z.number() })).optional(),
});

/** A grade category's name and its share of the grade, 0–1. */
export const CategoryShare = z.object({
  name: z.string().trim().min(1).max(100),
  weight: z.number().min(0).max(1),
});

/**
 * All that decides how a class's scores count. A closed grading period keeps a copy of the ones it had
 * once they change (issue 897).
 */
export const ClassRules = GradingRules.extend({
  categories: z.array(CategoryShare.extend({ id: Id, dropLowest: z.number().int() })),
});
export type ClassRules = z.infer<typeof ClassRules>;

/** Two categories with one name can't be told apart in a list or matched by an import. */
export const sameCategoryName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A whole list of categories, in the order people see. The weights needn't add up to 1, since
 * `weightedPercent` scales them, but with no weight at all nobody would have an average.
 */
const categoryList = <T extends typeof CategoryShare>(row: T) =>
  z
    .array(row)
    .min(1)
    .max(30)
    .refine(
      (list) =>
        list.every((c, i) => list.findIndex((o) => sameCategoryName(o.name, c.name)) === i) &&
        list.some((c) => c.weight > 0),
    );

/** The school's standard categories, which every new class starts with a copy of (issue 861). */
export const StandardCategories = categoryList(CategoryShare);
export type StandardCategories = z.infer<typeof StandardCategories>;

/** What a school starts with. Stored text the school changes, not a translation. */
export const DEFAULT_GRADE_CATEGORIES = [
  { name: "Homework", weight: 0.3 },
  { name: "Quizzes", weight: 0.3 },
  { name: "Tests", weight: 0.4 },
] as const satisfies StandardCategories;

export const ResultStatus = z.enum([
  "notSubmitted",
  "submitted",
  "graded",
  "missing",
  "late",
  "excused",
]);

/** What may still change after a grading period closes, as the school chose (issue 893). */
export const ClosedGrades = z.object({
  /** When a class's grading rules change: closed periods keep the rules they had, or follow the new ones. */
  rules: z.enum(["keep", "change"]),
  /** Who may change scores: no one, people with a role that allows it, or the class's teachers too. */
  scores: z.enum(["noOne", "chosen", "teachers"]),
});
export type ClosedGrades = z.infer<typeof ClosedGrades>;
export const DEFAULT_CLOSED_GRADES = {
  rules: "keep",
  scores: "chosen",
} as const satisfies ClosedGrades;

export type GradingRules = z.infer<typeof GradingRules>;
export type GradingSettings = z.infer<typeof GradingSettings>;
export type ResultStatus = z.infer<typeof ResultStatus>;

/** OneRoster 1.2 terms (GLOSSARY.md). */
export const Category = SchoolScoped.extend({
  sectionId: SectionId,
  name: z.string(),
  /** Share of the grade, 0–1. A section's weights usually add up to 1; `weightedPercent` scales them. */
  weight: z.number().min(0).max(1),
  /** How many of a student's lowest scores in this category don't count (issue 204). */
  dropLowest: z.number().int().min(0),
});

export const LineItem = SchoolScoped.extend({
  sectionId: SectionId,
  categoryId: Id,
  gradingPeriodId: Id,
  /** The topic, without the kind ("Revision", not "Test: Revision"). */
  title: z.string(),
  kind: WorkKind,
  description: z.string().optional(),
  assignedAt: IsoDateTime,
  dueAt: IsoDateTime,
  pointsPossible: z.number().positive(),
  source: z.enum(["assignments", "quizzes", "hifdh", "import", "lti"]),
});

export const Result = SchoolScoped.extend({
  lineItemId: Id,
  studentId: PersonId,
  status: ResultStatus,
  score: z.number().nullable(),
  submittedAt: IsoDateTime.nullable(),
  gradedAt: IsoDateTime.nullable(),
  comment: z.string().optional(),
  /** Only on missing work: it was handed in after it was marked and still counts as missing. Read `workStatus`. */
  handedInSince: z.literal(true).optional(),
  /** Set when an import brought this score in (#22): where from, and the score it brought, kept after a teacher changes it. */
  imported: z.object({ source: z.enum(["csv", "classroom"]), score: z.number() }).optional(),
});

/** A different due date for one student (issue 197). Without one, the class's date applies. */
export const DueDate = z.object({
  lineItemId: z.string().min(1),
  studentId: PersonId.min(1),
  dueAt: IsoDateTime,
});

export type Category = z.infer<typeof Category>;
export type LineItem = z.infer<typeof LineItem>;
export type Result = z.infer<typeof Result>;
export type DueDate = z.infer<typeof DueDate>;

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

/** A posted comment and who wrote it; `by` is null when that isn't known (an import, an older one). */
const SignedComment = z.object({ text: z.string(), by: z.string().nullable() });

/** A score as the average counts it (`scoreAsCounted`). */
export const ScoreAsCounted = z.object({
  /** Null when the work is excused. */
  score: z.number().nullable(),
  /** The teacher's score, when a late penalty changed it. */
  beforePenalty: z.number().nullable(),
  /** Marked late, or it lost points as late. */
  late: z.boolean(),
});

/** The work a reason is about. */
const Work = z.object({ lineItemId: Id, title: z.string(), pointsPossible: z.number() });

/** One score that a rule changed, so the grade isn't the plain sum of the scores (`gradeWorkings`). */
export const GradeReason = z.discriminatedUnion("kind", [
  Work.extend({ kind: z.literal("excused") }),
  // `score` is the score as it counts, or would have.
  Work.extend({ kind: z.enum(["dropped", "missing", "extraCredit"]), score: z.number() }),
  Work.extend({ kind: z.literal("late"), score: z.number(), beforePenalty: z.number() }),
]);
export type GradeReason = z.infer<typeof GradeReason>;

/** How a calculated grade comes about (issue 801). */
export const GradeWorkings = z.object({
  /** What the parts come to. */
  percent: z.number().nullable(),
  /** The categories that count, in the class's order, and any without weight that has scores. */
  parts: z.array(
    z.object({
      id: Id,
      name: z.string(),
      /** Its share of the grade, 0–1, once every category has scores. */
      share: z.number(),
      /** Its share until then; 0 while it has no scores. */
      shareNow: z.number(),
      /** The points that count; null while it has no scores. */
      points: z
        .object({ earned: z.number(), possible: z.number(), percent: z.number() })
        .nullable(),
      reasons: z.array(GradeReason),
    }),
  ),
});
export type GradeWorkings = z.infer<typeof GradeWorkings>;

/** One student's page for one class (issue 799): only that student's own results. */
export const ClassPage = z.object({
  section: Section.pick({ id: true, courseName: true }),
  teacherNames: z.array(z.string()),
  /** Whose page this is, for staff; a student and their parents know. */
  student: z
    .object({
      name: z.string(),
      lastDay: z.string().optional(),
      /** Scores that count here and that the family can't see yet, so their grade may differ; 0 with a typed final grade. */
      heldScores: z.number().int(),
    })
    .optional(),
  /** Null until something counts. Never show a missing grade as 0. */
  percent: z.number().nullable(),
  letter: z.string().nullable(),
  /** Percentage points moved by work due in the last two weeks (`gradeMove`); null with nothing to compare. */
  change: z.number().nullable(),
  /**
   * How the grade is worked out (issue 801). Null for a student or parent when the scores come to
   * another percent, because the teacher gave the grade (issue 203); staff then see both.
   */
  workings: GradeWorkings.nullable(),
  /** Work marked missing, oldest first, with the student's own due time. */
  missing: z.array(
    z.object({
      lineItem: LineItem,
      /** "online" when the student can still hand it in in the app; else the teacher decides. */
      turnIn: z.enum(["online", "teacher", "handedIn"]),
      comment: SignedComment.nullable(),
    }),
  ),
  /** Posted scores, latest due first. */
  scores: z.array(
    z.object({
      lineItem: LineItem,
      ...ScoreAsCounted.shape,
      comment: SignedComment.nullable(),
    }),
  ),
});

export type ClassPage = z.infer<typeof ClassPage>;

/** What the Grading rules editor opens with. */
export const ClassGradingRules = ClassRules.extend({
  categories: z.array(
    ClassRules.shape.categories.element.extend({
      /** How many assignments it has, in every grading period: one with any can't be removed. */
      work: z.number().int(),
    }),
  ),
  /** False when the school keeps categories from teachers (`setTeachersChangeCategories`). */
  mayChangeCategories: z.boolean(),
  /** Whether closed grading periods keep their rules or follow a change (`ClosedGrades`). */
  closedRules: ClosedGrades.shape.rules,
  version: z.string(),
});
export type ClassGradingRules = z.infer<typeof ClassGradingRules>;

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
  classPage: api
    .route({
      method: "GET",
      path: "/students/{studentId}/classes/{sectionId}",
      summary:
        "A student's grade, missing work and scores in one class this grading period; students and parents see posted work only",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(ByStudent.extend({ sectionId: SectionId }))
    .output(ClassPage),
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
        /** With the weights and dropped scores this period counts by; one added after it closed weighs 0. */
        categories: z.array(Category),
        rules: GradingRules,
        /** The rules a closed period keeps, when the class's have changed since (issue 897); else null. */
        keptRules: ClassRules.nullable(),
        lineItems: z.array(LineItem),
        /** The line items whose scores and comments students and parents can't see until they are posted. */
        held: z.array(Id),
        students: z.array(Person),
        results: z.array(Result),
        /** Students' own due dates (`ownDueDates`), which the late penalty counts from. */
        dueDates: z.array(DueDate),
        /** Weighted percent per student ID; null when nothing is graded. */
        averages: z.record(z.string(), z.number().nullable()),
        /** The teacher's final grade per student ID, which students and parents see in place of the average (issue 203). */
        overrides: z.record(z.string(), z.number()),
        left: z
          .array(Person)
          .optional()
          .describe("Left the school during the running period: still owed a final grade."),
        lastDays: z
          .record(z.string(), z.string())
          .optional()
          .describe("Last day at school, by student ID, ahead or past."),
      }),
    ),
  setFinalGrade: api
    .route({
      method: "PUT",
      path: "/sections/{sectionId}/final-grades/{studentId}",
      summary:
        "Set or clear a student's final grade for a grading period (today's by default), shown as their grade; the class's teachers and the principal only, and in a closed period whoever the school lets; audited",
    })
    .errors({ FORBIDDEN: apiErrors.FORBIDDEN, NOT_FOUND: {} })
    .input(
      BySection.extend({
        studentId: PersonId,
        gradingPeriodId: id.optional(),
        /** Null goes back to the calculated grade. */
        percent: z.number().min(0).nullable(),
      }),
    )
    .output(z.object({ percent: z.number().nullable() })),
  gradingRules: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/grading-rules",
      summary:
        "A class's late and missing rules and its categories, to change them; the class's teachers and the principal only",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(BySection)
    .output(ClassGradingRules),
  setGradingRules: api
    .route({
      method: "PUT",
      path: "/sections/{sectionId}/grading-rules",
      summary:
        "Set a class's late and missing rules and its whole list of categories, for open and later grading periods; closed ones keep theirs unless the school lets them change. A category left out is removed, unless it has assignments. The class's teachers and the principal only, and the school can keep category changes from teachers; refused if the rules changed since `version`; audited",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      BySection.extend({
        ...GradingRules.shape,
        categories: categoryList(
          CategoryShare.extend({
            /** Without one, or with one the class no longer has, the category is new. */
            id: id.optional(),
            dropLowest: z.number().int().min(0).max(50),
          }),
        ),
        version: z.string(),
        /** What the person was told happens to closed grading periods: refused, as `version` is, if the school has changed it. */
        closedRules: ClosedGrades.shape.rules,
      }),
    )
    .output(z.void()),
  standardCategories: api
    .route({
      method: "GET",
      path: "/school/grade-categories",
      summary:
        "The categories every new class starts with, and whether teachers may change their own classes'. Needs changeSchoolSettings",
    })
    .errors({ FORBIDDEN: {} })
    .output(
      z.object({
        categories: StandardCategories,
        teachersMayChange: z.boolean(),
        version: z.string(),
      }),
    ),
  setStandardCategories: api
    .route({
      method: "PUT",
      path: "/school/grade-categories",
      summary:
        "Set the categories new classes start with; classes that exist keep theirs. Refused if the list changed since `version`. Needs changeSchoolSettings",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ categories: StandardCategories, version: z.string() }))
    .output(z.object({ version: z.string() })),
  setTeachersChangeCategories: api
    .route({
      method: "PUT",
      path: "/school/teachers-change-grade-categories",
      summary:
        "Whether teachers may change the categories of their own classes. Needs changeSchoolSettings",
    })
    .errors({ FORBIDDEN: {} })
    .input(z.object({ on: z.boolean() }))
    .output(z.void()),
  closedGrades: api
    .route({
      method: "GET",
      path: "/school/closed-grades",
      summary: "What may change after a grading period closes. Needs changeSchoolSettings",
    })
    .errors({ FORBIDDEN: {} })
    .output(ClosedGrades),
  setClosedGrades: api
    .route({
      method: "PUT",
      path: "/school/closed-grades",
      summary:
        "Set what may change after a grading period closes; what isn't sent stays. No grade moves by itself. Needs changeSchoolSettings; audited",
    })
    .errors({ FORBIDDEN: {} })
    .input(ClosedGrades.partial())
    .output(ClosedGrades),
  closedAccess: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/closed-grades",
      summary:
        "Whether the viewer may change this class's grades in closed grading periods, and the names of the staff who may; for people who read the class's work",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(BySection)
    .output(z.object({ mayChange: z.boolean(), names: z.array(z.string()) })),
  setResult: api
    .route({
      method: "PUT",
      path: "/line-items/{lineItemId}/results/{studentId}",
      summary:
        "Enter or clear one score; the class's teachers and the principal only, and in a closed grading period whoever the school lets",
    })
    .errors({ FORBIDDEN: apiErrors.FORBIDDEN, NOT_FOUND: {} })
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
          /** Percentage points moved by work due in the last two weeks (`gradeMove`). */
          change: z.number().nullable(),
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
