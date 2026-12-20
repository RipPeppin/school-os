import { schoolInstant } from "@school-os/contract";
import { hubPlain } from "@school-os/contract/staff-text";
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { addDays } from "../clock.ts";
import { schoolSchema as t, type SchoolDb } from "../db/index.ts";
import {
  containsText,
  excerpt,
  rankName,
  selected,
  type Ranked,
  type SearchTerms,
} from "../search-query.ts";
import { readableMessage, visible, type HubDirectory } from "./access.ts";
import { activity, receiptLinks, resolutions } from "./read.ts";

const topicLink = (id: string) => "/staff-hub?topic=" + encodeURIComponent(id);
const messageLink = (id: string) => "/staff-hub?message=" + encodeURIComponent(id);
const { hubTopic: h, hubResolution: r } = t;

// A topic can be open again. Match both versions and keep the current decision first.
async function decisions(
  db: SchoolDb,
  d: HubDirectory,
  text: string,
  ids?: string[],
): Promise<Ranked[]> {
  const past = (match: boolean) => sql`exists(select 1 from ${r} where ${r.topicId}=${h.id}
      ${match ? sql`and ${containsText(r.summary, text)}` : sql``})`;
  const topics = await db
    .select()
    .from(h)
    .where(
      and(
        visible(d),
        ids && inArray(h.id, ids),
        or(isNotNull(h.resolvedAt), past(false)),
        text
          ? or(containsText(h.title, text), containsText(h.summary, text), past(true))
          : undefined,
      ),
    )
    .orderBy(desc(sql`search_norm(${h.title}) = search_norm(${text}::text)`), desc(h.lastSeq))
    .limit(5);
  const byId = new Map(
    d.people.map((person) => [person.id, person.givenName + " " + person.familyName]),
  );
  const results = await Promise.all(
    topics.map(async (topic): Promise<Ranked[]> => {
      // Each history page and its references recheck visibility.
      const { id, title, summary, resolvedBy, resolvedAt, receipts } = topic;
      const previous = await resolutions(db, d, { topicId: id });
      const links = await receiptLinks(db, d, id, receipts);
      const versions = [
        ...(resolvedAt
          ? [{ summary, resolvedAt, resolvedBy, reopenedAt: null, receipts: links(receipts) }]
          : []),
        ...previous.items,
      ];
      if (!versions.length) return [];
      const history = versions.map((version) => ({
        at: version.resolvedAt,
        resolver: version.resolvedBy ? (byId.get(version.resolvedBy) ?? null) : null,
        summary: version.summary,
        reopenedAt: version.reopenedAt,
        sources: version.receipts.map((source) => ({
          title: hubPlain(source.excerpt),
          href: messageLink(source.messageId),
        })),
      }));
      return [
        {
          score: rankName(text, title, ...history.map((v) => v.summary)),
          hit: {
            kind: "decision",
            id,
            title,
            href: topicLink(id),
            answer: { kind: "decision", decisions: history },
          },
        },
      ];
    }),
  );
  return results.flat();
}

export async function searchHub(db: SchoolDb, d: HubDirectory, q: SearchTerms): Promise<Ranked[]> {
  const { type, intent, text, from, before } = q;
  if (intent === "decision" || type === "decision") return decisions(db, d, text);
  const hits: Ranked[] = [];
  const wanted = selected(q, "decision");
  if (wanted?.length) hits.push(...(await decisions(db, d, text, wanted)));
  if (!type && !from && !before) {
    for (const ch of d.channels) {
      const score = rankName(text, ch.name);
      if (ch.joined && (q.only ? selected(q, "channel")?.includes(ch.id) : score > 1))
        hits.push({
          score,
          hit: {
            kind: "channel",
            id: ch.id,
            title: ch.name,
            href: "/staff-hub?channel=" + encodeURIComponent(ch.id),
          },
        });
    }
  }
  const authors = from
    ? d.people
        .filter((p) => rankName(from, p.givenName + " " + p.familyName, p.arabicName) > 1)
        .map((p) => p.id)
    : undefined;
  if (authors && !authors.length) return hits;
  const files = selected(q, "document")
    ?.filter((id) => id.startsWith("hub:"))
    .map((id) => id.slice(4));
  if (type !== "message" && (files ? files.length : text || type === "document")) {
    const { hubMessage: m, hubUpload: u, fileText: f } = t;
    const documents = await db
      .select({ id: m.id, files: m.files, key: u.key, content: f.content })
      .from(u)
      .leftJoin(f, eq(u.key, f.key))
      .innerJoin(m, eq(m.id, u.messageId))
      .innerJoin(h, eq(h.id, m.topicId))
      .where(
        and(
          visible(d),
          readableMessage(d),
          isNull(u.expiredAt),
          authors && inArray(m.authorId, authors),
          before ? lt(m.sentAt, schoolInstant(before, d.timeZone)) : undefined,
          files && inArray(u.key, files),
          sql`${u.type} ~ '^(application|text)/'`,
          // Check the exact file on the post, including when several files share a message.
          sql`exists (select 1 from jsonb_array_elements(${m.files}) file
            where file->>'key'=${u.key} ${
              text
                ? sql`and (${containsText(f.content, text)}
              or ${containsText(sql`file->>'name'`, text)}
              or ${containsText(sql`file->>'caption'`, text)})`
                : sql``
            })`,
        ),
      )
      .orderBy(desc(m.seq), u.key)
      .limit(10);
    for (const doc of documents) {
      const file = doc.files.find((row) => row.key === doc.key);
      if (!file) continue;
      const detail =
        text && doc.content && rankName(text, doc.content) > 1 ? doc.content : file.caption;
      hits.push({
        score: rankName(text, file.name, detail),
        hit: {
          kind: "document",
          title: file.name,
          id: "hub:" + doc.key,
          href: messageLink(doc.id),
          ...(detail && { detail: excerpt(detail, text) }),
        },
      });
    }
  }
  if (type === "document") return hits;
  const ids = selected(q, "message");
  if (ids && !ids.length) return hits;
  const page = await activity(
    db,
    d,
    {
      ...(text && { phrase: text }),
      ...(before && { until: addDays(before, -1) }),
    },
    authors,
    ids,
  );
  for (const { title, decision, message: m } of page.items) {
    const body = hubPlain(m.body) || m.poll?.question || m.files[0]?.name;
    if (m.deleted && !decision) continue;
    const detail = decision || body;
    hits.push({
      score: rankName(text, title, detail, ...m.files.map((f) => f.name)),
      hit: {
        kind: decision ? "decision" : "message",
        title: title || excerpt(detail || "", text),
        id: decision ? m.topicId : m.id,
        href: decision ? topicLink(m.topicId) : messageLink(m.id),
        ...(detail && { detail: excerpt(detail, text) }),
      },
    });
  }
  return hits;
}
