import type { PersonId } from "@school-os/contract";
import { now } from "../clock.ts";

// Typing is a short-lived hint on this worker. A crash or a missed stop signal
// must never leave a last-activity timestamp in the school's records.
const lifetime = 5000;
type Writers = Map<PersonId, { until: number; timer: ReturnType<typeof setTimeout> }>;
const current = new Map<string, Writers>();
const key = (schoolId: string, topicId: string) => JSON.stringify([schoolId, topicId]);

let announce: (schoolId: string, topicId: string) => void = () => {};
/** Called whenever who is typing in a topic changes, including when a hint expires. */
export const onTypingChange = (listener: typeof announce) => {
  announce = listener;
};

export function typing(schoolId: string, topicId: string, personId: PersonId, active: boolean) {
  const id = key(schoolId, topicId);
  const people: Writers = current.get(id) ?? new Map();
  const remove = () => {
    people.delete(personId);
    if (!people.size && current.get(id) === people) current.delete(id);
  };
  const was = people.get(personId);
  clearTimeout(was?.timer);
  if (!active) {
    remove();
    if (was) announce(schoolId, topicId);
    return;
  }
  people.set(personId, {
    until: now().getTime() + lifetime,
    timer: setTimeout(() => {
      remove();
      announce(schoolId, topicId);
    }, lifetime).unref(),
  });
  current.set(id, people);
  announce(schoolId, topicId);
}

export function typingIn(
  schoolId: string,
  topicId: string,
  viewerId: PersonId,
  participants: PersonId[],
) {
  const people = current.get(key(schoolId, topicId));
  if (!people) return [];
  const cutoff = now().getTime();
  return [...people].flatMap(([id, entry]) =>
    entry.until > cutoff && id !== viewerId && participants.includes(id) ? [id] : [],
  );
}
