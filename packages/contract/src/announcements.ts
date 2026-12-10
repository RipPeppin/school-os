import type { Announcement, Audience, Person, Section } from "./schemas.ts";
import { hasRole } from "./schemas.ts";

type Poster = Pick<Person, "id" | "roles" | "permissions">;

const isOffice = (p: Poster) =>
  hasRole(p, "admin") && p.permissions.some((x) => x === "principal" || x === "office");

/**
 * Who may post to an audience: a class's teacher to that class, the principal and office to
 * anything. Screens and the server share it. shortcut: fixed rule; becomes a school setting later.
 */
export function canAnnounce(
  person: Poster,
  audience: Audience,
  section?: Pick<Section, "id" | "teacherIds">,
) {
  if (isOffice(person)) return true;
  return (
    audience.scope === "section" &&
    section?.id === audience.sectionId &&
    section.teacherIds.includes(person.id)
  );
}

/** Only the office may mark a notice urgent; emergency texts go through Alerts. */
export const canMarkUrgent = isOffice;

/** The author changes or removes their own notice; the principal may remove any. */
export function canChangeAnnouncement(
  person: Poster,
  announcement: Pick<Announcement, "authorId">,
) {
  return (
    announcement.authorId === person.id ||
    (hasRole(person, "admin") && person.permissions.includes("principal"))
  );
}
