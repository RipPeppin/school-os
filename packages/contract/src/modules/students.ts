import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { postRead } from "../procedure.ts";
import { PersonId, SectionId } from "../schemas.ts";

const Name = {
  id: PersonId,
  givenName: z.string(),
  familyName: z.string(),
  arabicName: z.string().optional(),
};

/** A student as the office's list and a student's page name them (issue 946). */
const StudentSummary = z.object({
  ...Name,
  gradeLevel: z.number().int().optional(),
  /** No longer at the school. */
  left: z.literal(true).optional(),
  /** The last day at school, past or coming; absent with no date set. */
  lastDay: z.iso.date().optional(),
});

export const StudentRow = StudentSummary.extend({ parents: z.array(z.object(Name)) });
export type StudentRow = z.infer<typeof StudentRow>;

export const StudentDetail = StudentSummary.extend({
  /** One list per household: parents who live apart are never in the same one. */
  households: z.array(
    z.array(
      z.object({
        ...Name,
        /** Only for those who may see it today (docs/privacy.md). */
        phone: z.string().optional(),
        email: z.string().optional(),
      }),
    ),
  ),
  /** Brothers and sisters still at the school. */
  siblings: z.array(StudentSummary),
  /** Today's classes, or those of the last day for a student who left. */
  classes: z.array(
    z.object({
      id: SectionId,
      courseName: z.string(),
      teachers: z.array(z.object(Name)),
    }),
  ),
  /** A class through which the viewer may write to this family; absent when they may not. */
  messageSectionId: SectionId.optional(),
});
export type StudentDetail = z.infer<typeof StudentDetail>;

export const studentsProcedures = {
  list: postRead
    .route({
      method: "POST",
      path: "/students/search",
      summary:
        "Every student, or those whose own or a parent's name matches, with parents' names. Needs managePeople",
    })
    .errors(apiErrors)
    .input(z.object({ query: z.string().max(200).optional() }))
    .output(z.array(StudentRow)),
  get: postRead
    .route({
      method: "POST",
      path: "/students/{studentId}",
      summary: "One student with parents, brothers and sisters, and classes. Needs managePeople",
    })
    .errors(apiErrors)
    .input(z.object({ studentId: PersonId }))
    .output(StudentDetail),
};
