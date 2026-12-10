import { ORPCError } from "@orpc/server";
import {
  type AttendanceStatus,
  type ErrorData,
  isOffice,
  TAKE_WINDOW_DAYS,
  TAKE_WINDOW_MESSAGE,
} from "@school-os/contract";
import { addDays } from "../generate.ts";
import { type Helpers } from "./helpers.ts";

export function attendanceHandlers(h: Helpers) {
  const {
    db,
    os,
    viewer,
    personById,
    assertCanSeeStudent,
    onRegister,
    sectionFor,
    assertNotOwnChild,
  } = h;
  return {
    forStudent: os.attendance.forStudent.handler(({ context, input }) => {
      assertCanSeeStudent(context, input.studentId);
      const records = db.attendance
        .filter((a) => a.studentId === input.studentId && a.sectionId === null)
        .sort((a, b) => b.date.localeCompare(a.date));
      const summary: Record<AttendanceStatus, number> = {
        present: 0,
        absent: 0,
        tardy: 0,
        excused: 0,
      };
      for (const r of records) summary[r.status]++;
      return { records, summary };
    }),
    sectionToday: os.attendance.sectionToday.handler(({ context, input }) => {
      const section = sectionFor(context, input.sectionId, "register");
      const taken = db.attendance.filter((a) => a.sectionId === section.id && a.date === db.today);
      return {
        date: db.today,
        taken: taken.length > 0,
        codes: ["present", "absent", "tardy", "excused"] as AttendanceStatus[],
        entries: onRegister(section).map((id) => ({
          student: personById(id),
          status: taken.find((a) => a.studentId === id)?.status ?? null,
        })),
      };
    }),
    take: os.attendance.take.handler(({ context, input }) => {
      const section = sectionFor(context, input.sectionId, "register");
      const register = onRegister(section);
      // The day the teacher took it (the screen sends it), within the window (as the server).
      const day = input.date;
      if (day > db.today || day < addDays(db.today, -TAKE_WINDOW_DAYS))
        throw new ORPCError("BAD_REQUEST", {
          message: TAKE_WINDOW_MESSAGE,
          data: { reason: "takeWindowClosed" } satisfies ErrorData,
        });
      for (const entry of input.entries) {
        if (!register.includes(entry.studentId)) throw new ORPCError("FORBIDDEN");
        assertNotOwnChild(context, entry.studentId);
      }
      for (const entry of input.entries) {
        const id = `att-${entry.studentId}-${section.id}-${day}`;
        db.attendance = db.attendance.filter((a) => a.id !== id);
        db.attendance.push({
          id,
          schoolId: db.school.id,
          studentId: entry.studentId,
          date: day,
          sectionId: section.id,
          status: entry.status,
        });
      }
      return { saved: input.entries.length };
    }),
    absencesToday: os.attendance.absencesToday.handler(({ context }) => {
      if (!isOffice(viewer(context))) throw new ORPCError("FORBIDDEN");
      return db.attendance
        .filter((a) => a.date === db.today && a.sectionId === null && a.status === "absent")
        .map((record) => ({
          record,
          student: personById(record.studentId),
          guardians: db.families
            .filter((f) => f.studentIds.includes(record.studentId))
            .flatMap((f) => f.guardianIds.map(personById)),
        }))
        .sort((a, b) => Number(Boolean(a.record.reason)) - Number(Boolean(b.record.reason)));
    }),
    correct: os.attendance.correct.handler(({ context, input }) => {
      if (!isOffice(viewer(context))) throw new ORPCError("FORBIDDEN");
      if (input.date > db.today) throw new ORPCError("BAD_REQUEST");
      assertNotOwnChild(context, input.studentId);
      const record = {
        id: `att-${input.studentId}-${input.sectionId ?? "day"}-${input.date}`,
        schoolId: db.school.id,
        studentId: input.studentId,
        date: input.date,
        sectionId: input.sectionId,
        status: input.status,
        reason: input.reason,
      };
      db.attendance = [...db.attendance.filter((a) => a.id !== record.id), record];
      return record;
    }),
    register: os.attendance.register.handler(({ context, input }) => {
      if (!isOffice(viewer(context))) throw new ORPCError("FORBIDDEN");
      return db.attendance
        .filter((a) => a.sectionId === null && a.date >= input.from && a.date <= input.to)
        .map((record) => ({ record, student: personById(record.studentId) }))
        .sort(
          (a, b) =>
            a.record.date.localeCompare(b.record.date) ||
            a.student.familyName.localeCompare(b.student.familyName),
        );
    }),
  };
}
