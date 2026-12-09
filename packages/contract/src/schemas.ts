import * as z from "zod";

// The target domain model (the WIP port). Every record carries a school ID (docs/features.md, "Many schools on one install").
const Id = z.string();
const SchoolScoped = z.object({ id: Id, schoolId: Id });
const IsoDate = z.string().describe("YYYY-MM-DD");

export const School = z.object({
  id: Id,
  name: z.string(),
  shortName: z.string(),
  /** OKLCH hue (0–360) of the school's one accent colour (ADR 0006). */
  accentHue: z.number().min(0).max(360),
  timeZone: z.string(),
  /** Letter grades, highest first: a percent at or above `min` gets `label`. */
  scoreScale: z.array(z.object({ label: z.string(), min: z.number() })),
  gradingPeriods: z.array(
    z.object({ id: Id, name: z.string(), startsOn: IsoDate, endsOn: IsoDate }),
  ),
});

export const Role = z.enum(["parent", "student", "teacher", "admin"]);
/** Admin permissions (#26). Principal sees everything; Office people and attendance; Billing money only. */
export const AdminPermission = z.enum(["principal", "office", "billing"]);

export const Language = z.enum(["en", "ar"]);

export const Person = SchoolScoped.extend({
  givenName: z.string(),
  familyName: z.string(),
  /** Name as the school writes it in Arabic, when it has one. */
  arabicName: z.string().optional(),
  /** Given name in Arabic, for greetings. Compound names like عبد الرحمن stay whole. */
  arabicGivenName: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  role: Role,
  /** Students only. 0 is kindergarten. */
  gradeLevel: z.number().int().min(0).max(12).optional(),
  permissions: z.array(AdminPermission).default([]),
  /** Staff only, for example "Science teacher". */
  title: z.string().optional(),
  /** The language this person chose; it follows them to every device (#25). */
  language: Language.optional(),
});

export const Family = SchoolScoped.extend({
  name: z.string(),
  guardianIds: z.array(Id),
  studentIds: z.array(Id),
});

export type School = z.infer<typeof School>;
export type Role = z.infer<typeof Role>;
export type AdminPermission = z.infer<typeof AdminPermission>;
export type Language = z.infer<typeof Language>;
export type Person = z.infer<typeof Person>;
export type Family = z.infer<typeof Family>;
