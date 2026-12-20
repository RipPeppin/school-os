import { holds } from "@school-os/contract";
import { and, desc, inArray, isNull, or } from "drizzle-orm";
import { isStaff, type SignedIn } from "./access.ts";
import { announcementsFor } from "./announcements.ts";
import { schoolSchema as t } from "./db/index.ts";
import { visibleLinks } from "./links.ts";
import { readableMemo } from "./memo.ts";
import {
  containsText,
  excerpt,
  rankName,
  selected,
  type Ranked,
  type SearchTerms,
} from "./search-query.ts";

export async function searchNotes(c: SignedIn, q: SearchTerms) {
  const { type, text } = q;
  const ids = selected(q, "note");
  const hits: Ranked[] = [];
  function add(
    kind: "announcement" | "note",
    id: string,
    title: string,
    href: string,
    body: string | null,
  ) {
    const score = rankName(text, title, body);
    if (!text || score > 1)
      hits.push({
        score,
        hit: { kind, id, title, href, ...(body && { detail: excerpt(body, text) }) },
      });
  }
  if (!type || type === "announcement") {
    const notice = t.announcement;
    const opened = selected(q, "announcement");
    const match = text
      ? or(containsText(notice.title, text), containsText(notice.body, text))
      : opened
        ? inArray(notice.id, opened)
        : undefined;
    for (const a of await announcementsFor(c, {}, match)) {
      add("announcement", a.id, a.title, "/?announcement=" + encodeURIComponent(a.id), a.body);
    }
  }
  if (type === "announcement") return hits;
  if (isStaff(c.viewer)) {
    const { rows } = await visibleLinks(c);
    for (const l of rows)
      add("note", "link:" + l.id, l.title, "/#link-" + encodeURIComponent(l.id), l.note);
  }
  const m = t.memoItem;
  const memos = await c.db
    .select()
    .from(m)
    .where(
      and(
        await readableMemo(c),
        ids &&
          inArray(
            m.id,
            ids.map((id) => id.slice("memo:".length)),
          ),
        text ? or(containsText(m.heading, text), containsText(m.body, text)) : undefined,
      ),
    )
    .orderBy(desc(m.weekOf), m.id)
    .limit(40);
  for (const row of memos)
    add(
      "note",
      "memo:" + row.id,
      row.heading,
      "/memo?week=" + row.weekOf + "#memo-" + encodeURIComponent(row.id),
      row.body,
    );
  if (holds(c.viewer, "recordDrills")) {
    const d = t.drill;
    const rows = await c.db
      .select()
      .from(d)
      .where(
        and(
          isNull(d.removedAt),
          ids &&
            inArray(
              d.id,
              ids.map((id) => id.slice("drill:".length)),
            ),
          text ? or(containsText(d.kind, text), containsText(d.notes, text)) : undefined,
        ),
      )
      .orderBy(desc(d.heldOn), desc(d.id))
      .limit(40);
    for (const row of rows)
      add(
        "note",
        "drill:" + row.id,
        row.kind + " · " + row.heldOn,
        "/drills#drill-" + encodeURIComponent(row.id),
        row.notes,
      );
  }
  return hits;
}
