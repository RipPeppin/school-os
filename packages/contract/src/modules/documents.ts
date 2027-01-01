import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";
import { Person, PersonId, SectionId } from "../schemas.ts";

const time = z.iso.time({ precision: -1 });
export const TripDetails = z.object({
  title: z.string().trim().min(1).max(120),
  place: z.string().trim().min(1).max(200),
  date: z.iso.date(),
  leavesAt: time,
  returnsAt: time,
  answerBy: z.iso.date(),
  note: z.string().trim().max(500),
});
export type TripDetails = z.infer<typeof TripDetails>;

const Revision = z.object({ id: z.string(), revision: z.int().positive() });
const Slip = TripDetails.extend({ ...Revision.shape, sectionId: SectionId, closed: z.boolean() });
const Student = Person.pick({ id: true, givenName: true, familyName: true, arabicName: true });
const Answer = z.object({ allow: z.boolean(), signature: z.string().trim().min(1).max(160) });
const SentSlip = Slip.extend({
  students: z.array(
    z.object({
      student: Student,
      // `ownChild`: the teacher is this child's guardian, so they aren't told where the slip stands.
      status: z.enum(["allowed", "denied", "pending", "conflict", "ownChild"]),
    }),
  ),
});
export type SentSlip = z.infer<typeof SentSlip>;
const ReceivedSlip = Slip.extend({ child: Student, answer: Answer.nullable() });
export type ReceivedSlip = z.infer<typeof ReceivedSlip>;
const Rules = z.object({ requireAll: z.boolean() });
const errors = { FORBIDDEN: {}, NOT_FOUND: {}, CONFLICT: {}, BAD_REQUEST: apiErrors.BAD_REQUEST };
export const documentsProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/documents",
      summary: "Field-trip slips for classes taught and children in care",
    })
    .errors({ FORBIDDEN: {} })
    .output(
      Rules.extend({
        canSetRules: z.boolean(),
        sections: z.array(z.object({ id: SectionId, name: z.string() })),
        sent: z.array(SentSlip),
        received: z.array(ReceivedSlip),
      }),
    ),
  create: api
    .route({
      method: "POST",
      path: "/documents",
      summary: "Send a permission slip to one class you teach",
    })
    .errors(errors)
    // `newId` names the new slip, so one sent again after a lost answer is the first, not a second.
    .input(TripDetails.extend({ sectionId: SectionId, newId: z.uuid() }))
    .output(z.object({ id: z.string() })),
  revise: api
    .route({
      method: "PUT",
      path: "/documents/{id}",
      summary: "Replace trip details and request fresh answers",
    })
    .errors(errors)
    .input(TripDetails.extend(Revision.shape))
    .output(z.object({ id: z.string() })),
  answer: api
    .route({
      method: "PUT",
      path: "/documents/{id}/answer",
      summary: "Sign a permission slip for your own child",
    })
    .errors(errors)
    .input(Revision.extend({ childId: PersonId, ...Answer.shape }))
    .output(z.object({ ok: z.boolean() })),
  remind: api
    .route({
      method: "POST",
      path: "/documents/{id}/remind",
      summary: "Remind families still missing an answer",
    })
    .errors(errors)
    .input(Revision)
    .output(z.object({ sent: z.number() })),
  setRules: api
    .route({
      method: "PUT",
      path: "/documents/rules",
      summary: "Choose whether every guardian must agree. Principal only",
    })
    .errors({ FORBIDDEN: {} })
    .input(Rules)
    .output(Rules),
};
