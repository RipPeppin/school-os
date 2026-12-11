import { ORPCError } from "@orpc/server";
import { type ConferenceSlot, hasRole, type PersonId, type Thread } from "@school-os/contract";
import { addMinutes, type ConferenceSlotRecord } from "../data/conferences.ts";
import { type FakeContext, type Helpers } from "./helpers.ts";

/**
 * Conference slots this viewer sees from `from` on (docs/privacy.md): their own as the teacher, and
 * as a parent their children's teachers' open slots plus their own children's bookings, never
 * another family's.
 */
export function visibleConferenceSlots(
  h: Helpers,
  context: FakeContext,
  from = h.db.today,
): ConferenceSlot[] {
  const { db, viewer, childrenOf, personById, teachesSection } = h;
  const me = viewer(context);
  const kids = childrenOf(me.id);
  const name = (id: string) => {
    const p = personById(id);
    return `${p.givenName} ${p.familyName}`;
  };
  return db.conferenceSlots
    .filter((s) => s.startsAt.slice(0, 10) >= from)
    .flatMap((s): ConferenceSlot[] => {
      const own = s.teacherId === me.id;
      const taught = own
        ? []
        : kids.filter((k) =>
            db.sections.some(
              (sec) => teachesSection(sec, s.teacherId) && sec.studentIds.includes(k.id),
            ),
          );
      const ours = s.studentId !== undefined && (own || kids.some((k) => k.id === s.studentId));
      if (!own && (!taught.length || (s.studentId !== undefined && !ours))) return [];
      return [
        {
          id: s.id,
          schoolId: s.schoolId,
          teacherId: s.teacherId,
          teacherName: name(s.teacherId),
          startsAt: s.startsAt,
          endsAt: s.endsAt,
          ...(ours &&
            s.studentId && { booking: { studentId: s.studentId, studentName: name(s.studentId) } }),
          studentIds: taught.map((k) => k.id),
        },
      ];
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export function conferencesHandlers(h: Helpers) {
  const { db, os, viewer, childrenOf, personById, stamp } = h;
  const visible = (context: FakeContext, slotId: string) =>
    visibleConferenceSlots(h, context).find((s) => s.id === slotId);
  return {
    list: os.conferences.list.handler(({ context }) => visibleConferenceSlots(h, context)),
    offer: os.conferences.offer.handler(({ context, input }) => {
      const me = viewer(context);
      if (!hasRole(me, "teacher")) throw new ORPCError("FORBIDDEN");
      const first = `${input.date}T${input.time.slice(0, 5)}:00`;
      const slots = Array.from({ length: input.count }, (_, i): ConferenceSlotRecord => {
        const startsAt = addMinutes(first, i * input.minutes);
        return {
          id: `conference-${crypto.randomUUID()}`,
          schoolId: db.school.id,
          teacherId: me.id,
          startsAt,
          endsAt: addMinutes(startsAt, input.minutes),
        };
      });
      // Past dates, and a run that spills past midnight, are mistakes.
      if (input.date < db.today || slots.at(-1)!.endsAt.slice(0, 10) !== input.date)
        throw new ORPCError("BAD_REQUEST");
      const mine = db.conferenceSlots.filter((s) => s.teacherId === me.id);
      if (slots.some((n) => mine.some((s) => n.startsAt < s.endsAt && s.startsAt < n.endsAt)))
        throw new ORPCError("CONFLICT");
      db.conferenceSlots.push(...slots);
      const ids = new Set(slots.map((s) => s.id));
      return visibleConferenceSlots(h, context).filter((s) => ids.has(s.id));
    }),
    book: os.conferences.book.handler(({ context, input }) => {
      const slot = visible(context, input.slotId);
      if (!slot) throw new ORPCError("NOT_FOUND");
      if (!slot.studentIds.includes(input.studentId)) throw new ORPCError("FORBIDDEN");
      const stored = db.conferenceSlots.find((s) => s.id === slot.id)!;
      const already = db.conferenceSlots.some(
        (s) =>
          s.teacherId === stored.teacherId &&
          s.studentId === input.studentId &&
          s.startsAt.slice(0, 10) >= db.today,
      );
      if (stored.studentId !== undefined || already) throw new ORPCError("CONFLICT");
      // A parent can't be in two meetings at once: any of their children counts. A half-sibling in
      // the child's other home isn't theirs, so that booking neither blocks nor shows (issue 281).
      const family = new Set([input.studentId, ...childrenOf(viewer(context).id).map((k) => k.id)]);
      const clash = db.conferenceSlots.find(
        (s) =>
          s.studentId !== undefined &&
          family.has(s.studentId) &&
          s.startsAt < stored.endsAt &&
          stored.startsAt < s.endsAt,
      );
      if (clash) throw new ORPCError("CONFLICT", { data: { clashWith: clash.id } });
      stored.studentId = input.studentId;
      return visible(context, slot.id)!;
    }),
    cancel: os.conferences.cancel.handler(({ context, input }) => {
      const me = viewer(context);
      const i = db.conferenceSlots.findIndex((s) => s.id === input.slotId);
      const slot = db.conferenceSlots[i];
      if (!slot) throw new ORPCError("NOT_FOUND");
      if (slot.teacherId === me.id) {
        db.conferenceSlots.splice(i, 1);
        if (slot.studentId) tellFamily(slot, slot.studentId);
      } else if (childrenOf(me.id).some((k) => k.id === slot.studentId)) delete slot.studentId;
      else throw new ORPCError("NOT_FOUND");
      return { ok: true };
    }),
  };

  /**
   * A message from the teacher to each of the child's guardians, through the inbox they already use,
   * in the guardian's language (the way the server's notice-text.ts picks one per reader).
   */
  function tellFamily(slot: ConferenceSlotRecord, studentId: PersonId) {
    const child = personById(studentId);
    const teacher = personById(slot.teacherId);
    const time = slot.startsAt.slice(11, 16);
    const day = (locale: string) =>
      new Date(`${slot.startsAt}Z`).toLocaleDateString(locale, {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
    const text = {
      en: {
        subject: `Conference cancelled: ${child.givenName} with ${teacher.givenName} ${teacher.familyName}`,
        body: `I've cancelled ${child.givenName}'s conference on ${day("en-US")} at ${time}. Book another time on the Conferences page, or reply here.`,
      },
      ar: {
        subject: `أُلغي لقاء ${child.arabicGivenName || child.givenName} مع ${teacher.arabicName || `${teacher.givenName} ${teacher.familyName}`}`,
        body: `ألغيتُ لقاء ${child.arabicGivenName || child.givenName} يوم ${day("ar-u-nu-latn")} الساعة ${time}. احجز موعدًا آخر من صفحة لقاءات أولياء الأمور، أو ردّ هنا.`,
      },
    };
    const sentAt = stamp();
    const guardianIds = new Set(
      db.families.filter((f) => f.studentIds.includes(studentId)).flatMap((f) => f.guardianIds),
    );
    for (const guardianId of guardianIds) {
      const { subject, body } = text[personById(guardianId).language ?? db.school.defaultLanguage];
      const thread: Thread = {
        id: `thread-${crypto.randomUUID()}`,
        schoolId: db.school.id,
        subject,
        participantIds: [teacher.id, guardianId],
        studentId,
        messages: [],
        readAt: { [teacher.id]: sentAt },
        starredBy: [],
        archivedBy: [],
      };
      thread.messages.push({ id: `${thread.id}-m0`, authorId: teacher.id, body, sentAt });
      db.threads.push(thread);
    }
  }
}

/** A booked slot as the meeting it is on the teacher's and the family's calendar. */
export const bookedAsEvent = (s: ConferenceSlot, studentId?: PersonId) =>
  s.booking && (!studentId || s.booking.studentId === studentId)
    ? [
        {
          id: `event-${s.id}`,
          schoolId: s.schoolId,
          title: `Conference: ${s.booking.studentName} with ${s.teacherName}`,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
          allDay: false,
          audience: { scope: "school" as const },
          kind: "meeting" as const,
        },
      ]
    : [];
