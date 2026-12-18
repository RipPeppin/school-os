// Wait only on a disposable signal. Database versions survive restarts and other workers.
// A disconnected browser simply asks from its last version again. No chat content in signals.
import { usesStaffHub, type PersonId } from "@school-os/contract";
import { sql } from "drizzle-orm";
import { staffAudiencesOf, type SignedIn } from "../access.ts";
import { schoolSchema as t } from "../db/index.ts";
import { deny, digest, directory, stamp } from "./access.ts";
import { badges } from "./read.ts";

type Listener = (topicId?: string) => void;
const listeners = new Map<string, Set<Listener>>();
const key = (schoolId: string, id: PersonId) => JSON.stringify([schoolId, id]);

export function wakeStaff(schoolId: string, people?: ReadonlySet<PersonId>, topicId?: string) {
  if (people) {
    for (const person of people)
      listeners.get(key(schoolId, person))?.forEach((wake) => wake(topicId));
  } else {
    for (const [name, set] of listeners)
      if (name.startsWith(`[${JSON.stringify(schoolId)},`)) set.forEach((wake) => wake());
  }
}

/** Increment in the same transaction as the change. Wake the matching open tabs after commit. */
export async function changed(c: Pick<SignedIn, "db" | "staffChanged">, people: PersonId[]) {
  const ids = [...new Set(people)].toSorted();
  if (!ids.length) return;
  // One array parameter and consistent lock order even for a school-wide message.
  await c.db.execute(sql`insert into ${t.hubProfile} (person_id, version)
    select id,1 from unnest(${sql.param(ids)}::text[]) as id order by id
    on conflict(person_id) do update set version=${t.hubProfile.version}+1`);
  c.staffChanged?.(ids);
}

// Idle waits read the viewer's own cursor and membership, not the whole staff
// directory or the entire school history. Authorize the actual page afresh on change.
async function version(c: SignedIn) {
  const { db, viewer } = c;
  const p = t.hubProfile;
  const mark = t.hubMark;
  const [row] = await db
    .select({
      value: sql<number>`coalesce((select ${p.version} from ${p} where ${p.personId}=${viewer.id}),0)`,
      due: sql<
        string | null
      >`(select max(${mark.reminder}) from ${mark} where ${mark.personId}=${viewer.id} and ${mark.reminder}<=${stamp()})`,
    })
    .from(t.school);
  const membership = await staffAudiencesOf(db, viewer);
  return digest([row, viewer.id, viewer.roles, viewer.access, c.today, membership.groupIds]);
}

export async function pulse(
  c: SignedIn,
  input: { after: string; wait: boolean; watch?: string | undefined },
  signal?: AbortSignal,
) {
  if (c.viewer.disabled || !usesStaffHub(c.viewer)) deny();
  const name = key(c.schoolId, c.viewer.id);
  let typing = false;
  let finish: Listener = () => {};
  const ready = new Promise<void>((resolve) => {
    finish = (topicId) => {
      if (topicId && topicId !== input.watch) return;
      typing = !!topicId;
      resolve();
    };
  });
  const cancel = () => finish();
  const set = listeners.get(name) ?? new Set<Listener>();
  listeners.set(name, set);
  set.add(finish);
  signal?.addEventListener("abort", cancel, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    let next = await version(c);
    if (signal?.aborted) return { kind: "idle" as const, version: next, typing: false };
    if (next === input.after && input.wait) {
      timer = setTimeout(cancel, 12000);
      await ready;
      if (!signal?.aborted) next = await version(c);
      if (next === input.after) return { kind: "idle" as const, version: next, typing };
    }
    const d = await directory(c, true);
    const counts = d.policy.enabled
      ? await badges(c.db, d)
      : { unread: 0, alerts: 0, latest: null, reminders: 0, reminder: null };
    return { kind: "updated" as const, version: next, enabled: d.policy.enabled, ...counts };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    set.delete(finish);
    if (!set.size) listeners.delete(name);
  }
}
