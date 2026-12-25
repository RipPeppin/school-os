import * as z from "zod";
import { useKept } from "@school-os/ui/lib/drafts";

/** A half-made event, new or a change, with the version a change was typed over. */
const EventDraft = z.object({
  title: z.string(),
  startDate: z.string(),
  startTime: z.string(),
  endDate: z.string().optional(),
  endTime: z.string().optional(),
  kind: z.string().optional(),
  who: z.enum(["school", "grade", "class", "me"]).optional(),
  grade: z.string().optional(),
  sectionId: z.string().optional(),
  place: z.string().optional(),
  note: z.string().optional(),
  multiDay: z.boolean().optional(),
  /** A new event's ID, so a save sent again is known. */
  newId: z.string().optional(),
  version: z.string().optional(),
});

/** `eventId` undefined is the one new event being written. */
export const eventDraftKey = (eventId: string | undefined) =>
  eventId ? `event:${eventId}` : "new-event";

export const useEventDraft = (eventId: string | undefined) =>
  useKept(eventDraftKey(eventId), EventDraft);
