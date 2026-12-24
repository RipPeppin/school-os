import { createHash } from "node:crypto";
import { getUpdates, type Highlight } from "../../scripts/updates/feed.ts";

// A question alone doesn't say what changed. Show its answer in the recap.
const summary = ({ title, detail }: Highlight["en"]) => (/[?؟]$/.test(title) ? detail : title);

/** The feed is newest first. Only the latest summary per kind travels with the app. */
export function buildRecap(highlights: Highlight[] = getUpdates().highlights) {
  const latest = new Map<Highlight["kind"], Highlight>();
  for (const note of highlights) {
    if (!latest.has(note.kind)) latest.set(note.kind, note);
  }
  const items = Array.from(latest.values(), ({ date, kind, en, ar }) => ({
    date,
    kind,
    en: summary(en),
    ar: summary(ar),
  }));
  // A note can be revised or cover another change on the same day.
  const revision = createHash("sha256")
    .update(JSON.stringify(highlights))
    .digest("hex")
    .slice(0, 16);
  return { items, total: highlights.length, revision };
}
