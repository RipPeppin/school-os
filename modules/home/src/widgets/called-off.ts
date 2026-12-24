import { groupOfEvent, type CalendarEvent, type PersonId } from "@school-os/contract";

import type { AttentionItem } from "./attention.tsx";

/** "Soccer team is off today" for each group meeting called off today (issue 964). */
export const calledOffToday = (
  /** Undefined until loaded: each page says so itself when the load fails. */
  events: CalendarEvent[] | undefined = [],
  today: string,
  words: {
    title: (group: string) => string;
    open: string;
    /** Names a parent's children the meeting is for; nothing for anyone else. */
    who?: ((studentIds: PersonId[]) => string) | undefined;
  },
): AttentionItem[] =>
  events.flatMap((e) =>
    e.calledOff && e.startsAt.startsWith(today)
      ? [
          {
            id: e.id,
            tone: "warning" as const,
            title: words.title(e.calledOff.group),
            detail: [words.who?.(e.studentIds ?? []), e.calledOff.reason]
              .filter(Boolean)
              .join(" · "),
            action: {
              label: words.open,
              link: { to: "/groups/$groupId", params: { groupId: groupOfEvent(e.id) ?? "" } },
            },
          },
        ]
      : [],
  );
