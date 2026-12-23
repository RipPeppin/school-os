import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { BySection, ByStudent, api } from "../procedure.ts";
import { IsoDate, SchoolScoped } from "../record.ts";
import { Person, PersonId, SectionId } from "../schemas.ts";

export const AttendanceStatus = z.enum(["present", "absent", "tardy", "excused"]);

export type AttendanceStatus = z.infer<typeof AttendanceStatus>;

export const AttendanceRecord = SchoolScoped.extend({
  studentId: PersonId,
  date: IsoDate,
  /** Null for the daily register the office keeps. */
  sectionId: SectionId.nullable(),
  status: AttendanceStatus,
  /** Set when a parent or the office gave a reason. */
  reason: z.string().optional(),
});
export type AttendanceRecord = z.infer<typeof AttendanceRecord>;

/**
 * How far back a teacher's register may land (today and this many days before): a change queued
 * offline over a long weekend still saves. Older days go to the office's correction.
 */
export const TAKE_WINDOW_DAYS = 7;
export const TAKE_WINDOW_MESSAGE =
  "Attendance can be saved for today and the week before only. Ask the office.";

/** A register as the screen shows it: one day's students and marks, for a class or a group. */
const Register = z.object({
  date: z.string(),
  taken: z.boolean(),
  /** The marks this school uses, in the order to offer them. */
  codes: z.array(AttendanceStatus).min(1),
  entries: z.array(
    z.object({
      student: Person,
      status: AttendanceStatus.nullable(),
      /** The viewer's own child, whom they may not mark (issue 119): someone else does. */
      ownChild: z.literal(true).optional(),
    }),
  ),
});
const Marks = z
  .array(
    z.object({
      studentId: PersonId,
      status: AttendanceStatus,
      /**
       * Nobody chose this mark: the screen's "present" for a student without one. Saved only if the
       * student still has no mark in this register; without the flag a mark always replaces.
       */
      byDefault: z.literal(true).optional(),
    }),
  )
  .max(200);

export const attendanceProcedures = {
  forStudent: api
    .route({
      method: "GET",
      path: "/students/{studentId}/attendance",
      summary: "A student's daily register this grading period, newest first, with totals",
    })
    .errors({ FORBIDDEN: {} })
    .input(ByStudent)
    .output(
      z.object({
        records: z.array(AttendanceRecord),
        /** Days this grading period by status. */
        summary: z.record(AttendanceStatus, z.number().int()),
      }),
    ),
  sectionToday: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/attendance/today",
      summary: "Today's attendance in one class, and whether it has been taken",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(BySection)
    .output(Register),
  take: api
    .route({
      method: "PUT",
      path: "/sections/{sectionId}/attendance/today",
      summary: "Save today's attendance for students in one class",
      description:
        "date is the day the screen showed, so a change sent later from the offline queue lands on that day. Accepted for today and the TAKE_WINDOW_DAYS before; older days are the office's to correct.",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      BySection.extend({
        entries: Marks,
        /** The school day the screen showed (see TAKE_WINDOW_DAYS). */
        date: z.iso.date(),
      }),
    )
    .output(z.object({ saved: z.number().int() })),
  groupToday: api
    .route({
      method: "GET",
      path: "/groups/{groupId}/attendance/today",
      summary:
        "Today's register in a group that takes attendance (issue 511), for the staff who run it; the office gets only the students nobody who runs it may mark (issue 815)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ groupId: z.string() }))
    .output(
      Register.extend({
        name: z.string(),
        /** False when today isn't one of the group's meeting days; it can't be taken then. */
        meets: z.boolean(),
        entries: z.array(
          Register.shape.entries.element.extend({
            /** Everyone who runs the group is this student's parent, so the office marks them (issue 815). */
            officeMarks: z.literal(true).optional(),
          }),
        ),
      }),
    ),
  takeGroup: api
    .route({
      method: "PUT",
      path: "/groups/{groupId}/attendance/today",
      summary: "Save a group's marks for one of its meeting days (issue 511)",
      description:
        "Like take: date is the day the screen showed, within TAKE_WINDOW_DAYS. Kept apart from the daily register, and no notice goes to families. The office may mark only the students groupToday gives it; those marks are audited.",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(z.object({ groupId: z.string(), entries: Marks, date: z.iso.date() }))
    .output(z.object({ saved: z.number().int() })),
  absencesToday: api
    .route({
      method: "GET",
      path: "/attendance/absences/today",
      summary:
        "Today's unexcused absences, unexplained first, and whether the class registers are all in",
    })
    .errors({ FORBIDDEN: {} })
    .output(
      z.object({
        absences: z.array(
          z.object({ record: AttendanceRecord, student: Person, guardians: z.array(Person) }),
        ),
        /** Class registers expected today, and how many of them aren't in. None on a day off. */
        registers: z.object({ expected: z.number().int(), missing: z.number().int() }),
        /**
         * Students with no mark in a class register that is otherwise in, because its teacher or
         * substitute is their parent (issue 804), or in a group that meets today, because everyone who
         * runs it is their parent (issue 815). The office marks them.
         */
        needsMark: z.array(
          z.discriminatedUnion("kind", [
            z.object({ kind: z.literal("class"), student: Person, sectionId: SectionId }),
            z.object({
              kind: z.literal("group"),
              student: Person,
              groupId: z.string(),
              name: z.string(),
            }),
          ]),
        ),
        /** Students marked absent or excused today, in any register, who aren't in `absences`. */
        otherAway: z.number().int(),
      }),
    ),
  correct: api
    .route({
      method: "POST",
      path: "/attendance/corrections",
      summary: "Change a mark or record its reason, on any day so far; audited",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        studentId: PersonId.min(1),
        date: z.iso.date(),
        /** Null for the daily register. */
        sectionId: SectionId.min(1).nullable(),
        status: AttendanceStatus,
        reason: z.string().trim().min(1).max(500),
      }),
    )
    .output(AttendanceRecord),
  register: api
    .route({
      method: "GET",
      path: "/attendance/register",
      summary: "The legal daily register between two dates, for export",
      description: "At most 366 days, from on or before to.",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: {} })
    .input(z.object({ from: z.iso.date(), to: z.iso.date() }))
    .output(z.array(z.object({ record: AttendanceRecord, student: Person }))),
};
