import type { ThreadWithPeople } from "@school-os/contract";

export const FOLDERS = ["inbox", "unread", "starred", "sent", "archived"] as const;
export type Folder = (typeof FOLDERS)[number];

/**
 * The threads one folder, class and search show, in the order given.
 * shortcut: filters in the browser over every thread the viewer is in; move to inputs on
 * messaging.threads when one person's threads outgrow a single response.
 */
export function filterThreads(
  threads: ThreadWithPeople[],
  {
    folder,
    sectionId,
    q,
    meId,
  }: {
    folder: Folder;
    sectionId?: string | undefined;
    q?: string | undefined;
    meId: string;
  },
) {
  const query = q?.trim().toLocaleLowerCase();
  return threads.filter((t) => {
    const inFolder = {
      inbox: !t.archived,
      unread: t.unread && !t.archived,
      starred: t.starred,
      sent: t.messages.some((m) => m.authorId === meId),
      archived: t.archived,
    }[folder];
    if (!inFolder || (sectionId && t.sectionId !== sectionId)) return false;
    if (!query) return true;
    return [
      t.subject,
      ...t.messages.map((m) => m.body),
      ...t.participants.flatMap((p) => [`${p.givenName} ${p.familyName}`, p.arabicName ?? ""]),
    ].some((text) => text.toLocaleLowerCase().includes(query));
  });
}

/** The classes the viewer's threads are about, for the class filter. */
export function threadClasses(threads: ThreadWithPeople[]) {
  const byId = new Map<string, string>();
  for (const t of threads) if (t.sectionId && t.sectionName) byId.set(t.sectionId, t.sectionName);
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}
