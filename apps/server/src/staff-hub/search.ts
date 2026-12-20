import { schoolInstant } from "@school-os/contract";
import { hubPlain } from "@school-os/contract/staff-text";
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { addDays } from "../clock.ts";
import { schoolSchema as t, type SchoolDb } from "../db/index.ts";
import { containsText, excerpt, rankName, type Ranked, type SearchTerms } from "../search-query.ts";
import { readableMessage, visible, type HubDirectory } from "./access.ts";
import { activity, matchesSummary, receiptLinks, resolutions } from "./read.ts";

const topicLink = (id: string) => "/staff-hub?topic=" + encodeURIComponent(id);
const messageLink = (id: string) => "/staff-hub?message=" + encodeURIComponent(id);
const { hubTopic: h, hubResolution: r } = t;

// A topic can be open again. Match both versions and keep the current decision first.
async function decisions(db: SchoolDb, d: HubDirectory, text: string): Promise<Ranked[]> {
  const past = (match: boolean) => sql`exists(select 1 from ${r} where ${r.topicId}=${h.id}
      ${match ? sql`and ${matchesSummary(text, r.summary)}` : sql``})`;
  const topics = await db
    .select()
    .from(h)
    .where(
      and(
        visible(d),
        or(isNotNull(h.resolvedAt), past(false)),
        text
          ? or(matchesSummary(text, h.title), matchesSummary(text, h.summary), past(true))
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
  if (!type && !from && !before) {
    for (const ch of d.channels) {
      const score = rankName(text, ch.name);
      if (ch.joined && score > 1)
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
  if (text && type !== "message") {
    const { hubMessage: m, hubUpload: u, fileText: f } = t;
    const documents = await db
      .select({ id: m.id, files: m.files, key: f.key, content: f.content })
      .from(f)
      .innerJoin(u, eq(u.key, f.key))
      .innerJoin(m, eq(m.id, u.messageId))
      .innerJoin(h, eq(h.id, m.topicId))
      .where(
        and(
          visible(d),
          readableMessage(d),
          isNull(u.expiredAt),
          authors && inArray(m.authorId, authors),
          before ? lt(m.sentAt, schoolInstant(before, d.timeZone)) : undefined,
          containsText(f.content, text),
        ),
      )
      .orderBy(desc(m.seq))
      .limit(10);
    for (const doc of documents) {
      const file = doc.files.find((row) => row.key === doc.key);
      if (file && doc.content)
        hits.push({
          score: rankName(text, file.name, doc.content),
          hit: {
            kind: "document",
            title: file.name,
            id: doc.id,
            href: messageLink(doc.id),
            detail: excerpt(doc.content, text),
          },
        });
    }
  }
  const page = await activity(
    db,
    d,
    {
      ...(text && { phrase: text }),
      ...(before && { until: addDays(before, -1) }),
      ...(type === "document" && { file: "document" as const }),
    },
    authors,
  );
  for (const { title, decision, message: m } of page.items) {
    const body = hubPlain(m.body) || m.poll?.question || m.files[0]?.name;
    if (m.deleted && !decision) continue;
    const detail = decision || body;
    hits.push({
      score: rankName(text, title, detail, ...m.files.map((f) => f.name)),
      hit: {
        kind: decision ? "decision" : type === "document" ? "document" : "message",
        title: title || excerpt(detail || "", text),
        id: decision ? m.topicId : m.id,
        href: decision ? topicLink(m.topicId) : messageLink(m.id),
        ...(detail && { detail: excerpt(detail, text) }),
      },
    });
  }
  return hits;
}
