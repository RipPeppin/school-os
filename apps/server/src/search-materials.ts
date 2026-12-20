// Learning materials. Build destinations from active enrolments and the same class and work
// rules the reader uses. Never search the JSON of a quiz (it contains the answer key).
import {
  holds,
  isScheduled,
  plainText,
  workView,
  type WorkAttachment,
  type SectionId,
} from "@school-os/contract";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { factsOf, inForceOn, type SignedIn } from "./access.ts";
import { schoolSchema as t } from "./db/index.ts";
import { containsText, excerpt, rankName, type Ranked, type SearchTerms } from "./search-query.ts";

export async function searchMaterials(c: SignedIn, { text }: SearchTerms): Promise<Ranked[]> {
  const { db, viewer, today } = c;
  const facts = await factsOf(c);
  const family = [viewer.id, ...facts.children.map((child) => child.studentId)];
  const member = t.sectionMember;
  const enrolled = family.length
    ? await db
        .select()
        .from(member)
        .where(
          and(
            inArray(member.personId, family),
            eq(member.kind, "student"),
            inForceOn(member.startsOn, member.endsOn, today),
          ),
        )
        .orderBy(member.personId)
    : [];
  const students = new Map(enrolled.map((row) => [row.sectionId, row.personId]));
  const classes = await db.select({ id: t.section.id }).from(t.section);
  const teaches = (id: SectionId) => facts.teaches.has(id);
  const staff = classes
    .filter(({ id }) => teaches(id) || holds(viewer, "viewAssignments", id))
    .map((s) => s.id);
  const visible = [...new Set([...staff, ...students.keys()])];
  if (!visible.length) return [];
  const hits: Ranked[] = [];
  const files = new Map<string, { title: string; href: string }>();
  function collect(file: WorkAttachment, href: string) {
    if (file.kind === "file") files.set(file.key, { title: file.name, href });
  }
  function add(id: string, title: string, href: string, body = "") {
    const score = rankName(text, title, body);
    if (!text || score > 1)
      hits.push({
        score,
        hit: { kind: "document", id, title, href, ...(body && { detail: excerpt(body, text) }) },
      });
  }
  const unit = t.unit;
  const units = await db
    .select()
    .from(unit)
    .where(
      and(
        inArray(unit.sectionId, visible),
        or(
          eq(unit.hidden, false),
          inArray(
            unit.sectionId,
            staff.filter((id) => !students.has(id)),
          ),
        ),
      ),
    )
    .orderBy(unit.id);
  for (const u of units) {
    const student = students.get(u.sectionId);
    const section = encodeURIComponent(u.sectionId);
    const href =
      (student
        ? "/units?class=" + section + "&student=" + encodeURIComponent(student)
        : "/classes/" + section + "/units") +
      "#unit-" +
      encodeURIComponent(u.id);
    add("unit:" + u.id, u.title, href);
    for (const [i, item] of u.items.entries()) {
      if (item.kind === "page")
        add("page:" + u.id + ":" + i, item.title, href + "-" + i, plainText(item.body));
      if (item.kind === "attachment") collect(item.attachment, href + "-" + i);
    }
  }
  const w = t.lineItem;
  const work = await db
    .select()
    .from(w)
    .where(
      and(
        inArray(w.sectionId, visible),
        text
          ? or(
              containsText(w.title, text),
              containsText(w.description, text),
              sql`jsonb_array_length(${w.attachments})>0 or exists(select 1 from ${t.submission} where ${t.submission.lineItemId}=${w.id} and jsonb_array_length(${t.submission.attachments})>0)`,
            )
          : undefined,
      ),
    )
    .orderBy(w.id);
  const submitted: string[] = [];
  for (const row of work) {
    const { id, sectionId } = row;
    const student = students.get(sectionId);
    const staffWork = teaches(sectionId) || holds(viewer, "viewWork", sectionId);
    const view = student && workView(facts, student, [sectionId]);
    if (!staffWork && !(view && !isScheduled(row, today))) continue;
    const href =
      "/work/" +
      encodeURIComponent(id) +
      (student && !staffWork ? "?student=" + encodeURIComponent(student) : "");
    add("work:" + id, row.title, href, row.description ?? "");
    for (const file of row.attachments) collect(file, href);
    submitted.push(id);
  }
  const sub = t.submission;
  if (submitted.length) {
    const rows = await db
      .select({
        student: sub.studentId,
        id: sub.lineItemId,
        attachments: sub.attachments,
        section: w.sectionId,
      })
      .from(sub)
      .innerJoin(w, eq(w.id, sub.lineItemId))
      .where(
        and(inArray(sub.lineItemId, submitted), sql`jsonb_array_length(${sub.attachments})>0`),
      );
    for (const row of rows) {
      const view = workView(facts, row.student, [row.section]);
      if (!view) continue;
      const href =
        "/work/" + encodeURIComponent(row.id) + "?student=" + encodeURIComponent(row.student);
      for (const file of row.attachments) collect(file, href);
    }
  }

  if (files.size) {
    // A Staff Hub key pasted into class materials cannot turn a private post into a class file.
    const f = t.fileText,
      hub = t.hubUpload;
    const keys = [...files.keys()];
    const privateFiles = new Set(
      (await db.select({ key: hub.key }).from(hub).where(inArray(hub.key, keys))).map((r) => r.key),
    );
    const snippets = new Map<string, string>();
    if (text) {
      const rows = await db
        .select({ key: f.key, content: f.content })
        .from(f)
        .leftJoin(hub, eq(hub.key, f.key))
        .where(and(inArray(f.key, keys), isNull(hub.key), containsText(f.content, text)));
      for (const row of rows) if (row.content) snippets.set(row.key, excerpt(row.content, text));
    }
    for (const [key, file] of files) {
      if (!privateFiles.has(key))
        add("attachment:" + key, file.title, file.href, snippets.get(key));
    }
  }
  return hits;
}
