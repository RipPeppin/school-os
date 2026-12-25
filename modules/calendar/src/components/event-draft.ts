import * as z from "zod";
import { useKept } from "@school-os/ui/lib/drafts";

/** A half-made change to one event, with the version it was typed over. */
const EventDraft = z.object({
  title: z.string(),
  startDate: z.string(),
  startTime: z.string(),
  endDate: z.string().optional(),
  endTime: z.string().optional(),
  kind: z.string().optional(),
  audience: z.string().optional(),
  allDay: z.boolean().optional(),
  version: z.string().optional(),
});

export const useEventDraft = (eventId: string) => useKept(`event:${eventId}`, EventDraft);
