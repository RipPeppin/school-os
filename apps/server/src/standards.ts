// Curriculum standard sets (issue 606): import from a CASE link, a CASE file or the school's own
// spreadsheet, preview first, and turn a set on or off. A standard is never deleted: work tagged with it
// keeps pointing at it, so a re-import updates it in place by its permanent ID, or retires it.
import { ORPCError } from "@orpc/server";
import {
  MAX_STANDARDS_BYTES,
  PREVIEW_LISTED,
  standardsCsv,
  type StandardSetSummary,
  type StandardsListed,
  type StandardsProblem,
  type StandardsSource,
} from "@school-os/contract";
import { and, asc, eq, getTableColumns, inArray, ne, sql } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { authed, can } from "./access.ts";
import * as audit from "./audit.ts";
import { schoolNow } from "./clock.ts";
import { inBatches, schoolSchema as t, type SchoolDb } from "./db/index.ts";
import {
  compare,
  readCase,
  readStandardsCsv,
  type StandardRow,
  type StandardsFile,
} from "./standards-import.ts";
import { readLink } from "./standards-link.ts";
import { choicesFor, coverageFor } from "./standard-tags.ts";
import { sectionOf } from "./core.ts";

const os = authed;
const set = t.standardSet;
const s = t.standard;
type SetRow = typeof set.$inferSelect;
type Imported =
  | { kind: "problem"; problem: StandardsProblem }
  | { kind: "stale" }
  | { kind: "saved"; set: StandardSetSummary };

const summary = {
  ...getTableColumns(set),
  current: sql<number>`(count(${s.id}) filter (where not ${s.retired}))::int`,
  retired: sql<number>`(count(${s.id}) filter (where ${s.retired}))::int`,
};
const toSummary = (row: StandardSetSummary): StandardSetSummary => ({
  ...row,
  importedAt: new Date(row.importedAt).toISOString(),
});
const summaries = (db: Pick<SchoolDb, "select">) =>
  db.select(summary).from(set).leftJoin(s, eq(s.setId, set.id)).groupBy(set.id).$dynamic();

/** The file behind a source, parsed. A link is fetched here, so call it outside a transaction. */
async function readSource(
  source: StandardsSource,
): Promise<{ file: StandardsFile } | { problem: StandardsProblem }> {
  let read;
  if (source.kind === "csv") read = readStandardsCsv(source.file, source);
  else if (source.kind === "case") read = readCase(source.file);
  else {
    const link = await readLink(source.url);
    if ("problem" in link) return link;
    read = readCase(link.text);
  }
  return read.ok ? { file: read.value } : { problem: read.problem };
}

/** The set this file updates, if the school has it: a CASE package by its GUID, a spreadsheet by `setId`. */
async function findSet(
  db: SchoolDb,
  file: StandardsFile,
  setId: string | undefined,
): Promise<{ existing: SetRow | undefined } | { problem: StandardsProblem }> {
  const [asked] = setId ? await db.select().from(set).where(eq(set.id, setId)) : [];
  if (setId && !asked) throw new ORPCError("NOT_FOUND");
  // Importing another set's file here would retire everything in this one.
  if (asked && asked.sourceId !== file.sourceId)
    return { problem: { code: "otherSet", detail: asked.title } };
  if (asked || file.sourceId === null) return { existing: asked };
  const [existing] = await db.select().from(set).where(eq(set.sourceId, file.sourceId));
  return { existing };
}

/**
 * A new set made from a file whose IDs the school has already would be a second copy of that set. An ID in
 * `own`, the set being updated, is fine wherever else it is: a CASE package may bring it later.
 */
async function idElsewhere(db: SchoolDb, file: StandardsFile, own: Set<string>) {
  if (file.sourceId !== null) return undefined;
  const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  // Only IDs that are unique everywhere: two of the school's sets may both number their rows 1, 2, 3.
  const ids = file.standards.flatMap((x) =>
    x.sourceId && uuid.test(x.sourceId) && !own.has(x.sourceId) ? x.sourceId : [],
  );
  if (!ids.length) return undefined;
  const [found] = await db
    .select({ sourceId: s.sourceId, title: set.title })
    .from(s)
    .innerJoin(set, eq(set.id, s.setId))
    .where(inArray(s.sourceId, ids))
    .orderBy(asc(s.position))
    .limit(1);
  const row = file.standards.find((x) => x.sourceId === found?.sourceId)?.row;
  return found && { code: "idInOtherSet" as const, detail: found.title, ...(row ? { row } : {}) };
}

/**
 * A spreadsheet has no ID of its own, so a new set with a title the school has is that set again: saved
 * twice because the first reply was lost, or by two people at once. An update may keep the title it has,
 * even one a CASE set shares, but not take another set's.
 */
async function titleTaken(db: SchoolDb, title: string, existing: SetRow | undefined) {
  // One letter can be stored two ways, such as Å as one character or as A and a ring.
  const same = (x: string) => x.trim().toLowerCase().normalize("NFC");
  if (existing && same(existing.title) === same(title)) return undefined;
  const sets = await db.select({ title: set.title }).from(set);
  const found = sets.find((x) => same(x.title) === same(title));
  return found && { code: "titleTaken" as const, detail: found.title };
}

/** What a file would change now, with a fingerprint of the file and of the set it was compared with. */
async function plan(db: SchoolDb, file: StandardsFile, setId: string | undefined) {
  const found = await findSet(db, file, setId);
  if ("problem" in found) return found;
  const { existing } = found;
  const before: StandardRow[] = existing
    ? await db.select().from(s).where(eq(s.setId, existing.id)).orderBy(asc(s.position), asc(s.id))
    : [];
  const problem =
    (await idElsewhere(db, file, new Set(before.map((x) => x.sourceId)))) ??
    (file.sourceId === null ? await titleTaken(db, file.title, existing) : undefined);
  if (problem) return { problem };
  const compared = compare(before, file.standards, () => `standard-${randomUUID()}`);
  if (!compared.ok) return { problem: compared.problem };
  // The IDs, and the mark downloadCsv starts a file with, can push the school's copy over what it may import.
  if (
    file.sourceId === null &&
    new TextEncoder().encode(`\uFEFF${standardsCsv(compared.value.rows)}`).length >
      MAX_STANDARDS_BYTES
  )
    return { problem: { code: "tooBigWithIds" as const } };
  const known = existing && { id: existing.id, title: existing.title, notice: existing.notice };
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([file, known ?? null, before]))
    .digest("hex");
  return { existing, before, changes: compared.value, fingerprint };
}

const listed = <T, U>(rows: T[], item: (row: T) => U) => ({
  count: rows.length,
  first: rows.slice(0, PREVIEW_LISTED).map((row) => item(row)),
});
/** Standards as the preview shows them, with parents by name. `rows` holds every parent they can have. */
function lister(rows: StandardRow[]) {
  const byId = new Map(rows.map((x) => [x.id, x]));
  return (
    { code, text, subject, grades, type, parentId }: StandardRow,
    fullParent = false,
  ): StandardsListed => {
    const parent = parentId === null ? undefined : byId.get(parentId);
    const name = parent && (parent.code ?? parent.text);
    return {
      code,
      text,
      subject,
      grades,
      type,
      parent: (fullParent && parent?.code ? `${parent.code} ${parent.text}` : name) ?? null,
    };
  };
}

export const standards = {
  choices: os.standards.choices.handler(async ({ context, input }) => {
    const section = await sectionOf(context.db, input.sectionId);
    // Whoever may edit the class's units and assignments.
    await can.gradeWork(context, section.id);
    // One snapshot: a set turned on between its queries would give a page of the old list the new version.
    return context.db.transaction(
      (tx) => choicesFor(tx, section, input.query ?? "", input.offset ?? 0),
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  }),

  coverage: os.standards.coverage.handler(async ({ context, input }) => {
    const section = await sectionOf(context.db, input.sectionId);
    // "Assessed" says that a grade exists, so only whoever may see the class's grades: not an assistant.
    await can.readWork(context, section.id);
    // Hidden units count only for whoever the Units tab shows them to: not a teacher whose child is in the class.
    const { staff } = await can.readClass(context, section.id);
    return coverageFor(context.db, section, input.offset ?? 0, staff);
  }),

  sets: os.standards.sets.handler(async ({ context }) => {
    can.manageStandards(context.viewer);
    return (await summaries(context.db).orderBy(asc(set.title), asc(set.id))).map(toSummary);
  }),

  list: os.standards.list.handler(async ({ context, input }) => {
    can.manageStandards(context.viewer);
    const { db } = context;
    const [found] = await db.select({ id: set.id }).from(set).where(eq(set.id, input.setId));
    if (!found) throw new ORPCError("NOT_FOUND");
    return db
      .select()
      .from(s)
      .where(and(eq(s.setId, input.setId), eq(s.retired, false)))
      .orderBy(asc(s.position));
  }),

  preview: os.standards.preview.handler(async ({ context, input }) => {
    can.manageStandards(context.viewer);
    const read = await readSource(input.source);
    if ("problem" in read) return { kind: "problem" as const, problem: read.problem };
    const { file } = read;
    const planned = await plan(context.db, file, input.setId);
    if ("problem" in planned) return { kind: "problem" as const, problem: planned.problem };
    const { existing, before, changes, fingerprint } = planned;
    const { added, changed, returned, retired, moved, rows } = changes;
    const touched = added.length + changed.length + returned.length + retired.length;
    const now = lister(rows);
    const old = lister(before);
    const revised = (x: { row: StandardRow; before: StandardRow }) => {
      const { code, text, subject, grades, type, parentId } = x.row;
      const reparented = x.before.parentId !== parentId;
      // Two parents can share a code: their wording then tells the old one from the new.
      const alike = reparented && now(x.row).parent === old(x.before).parent;
      const was = old(x.before, alike);
      return {
        ...now(x.row, alike),
        before: {
          ...(was.code !== code && { code: was.code }),
          ...(was.text !== text && { text: was.text }),
          ...(was.subject !== subject && { subject: was.subject }),
          ...(was.grades.join() !== grades.join() && { grades: was.grades }),
          ...(reparented && { parent: was.parent }),
          ...(was.type !== type && { type: was.type }),
        },
      };
    };
    const { title, notice } = file;
    const url = input.source.kind === "link" ? input.source.url : (existing?.url ?? null);
    const setBefore = existing && {
      ...(existing.title !== title && { title: existing.title }),
      ...(existing.notice !== notice && { notice: existing.notice }),
      ...(existing.url !== url && { url: existing.url }),
    };
    return {
      kind: "ready" as const,
      title,
      notice,
      url,
      before: setBefore ?? {},
      updates: existing?.title ?? null,
      added: listed(added, now),
      changed: listed(changed, revised),
      returned: listed(returned, revised),
      retired: listed(retired, old),
      unchanged: rows.length - added.length - changed.length - returned.length,
      moved,
      repeatedCodes: file.repeatedCodes.slice(0, PREVIEW_LISTED),
      upToDate: !touched && !moved && !!setBefore && Object.keys(setBefore).length === 0,
      fingerprint,
    };
  }),

  import: os.standards.import.handler(async ({ context, input }) => {
    can.manageStandards(context.viewer);
    const { db, schoolId, viewer } = context;
    const { source } = input;
    const read = await readSource(source);
    if ("problem" in read) return { kind: "problem" as const, problem: read.problem };
    const { file } = read;
    const importedAt = await schoolNow(db);
    return audit.change<Imported>(db, async (tx) => {
      // One import at a time, so what is compared here is what gets saved.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('standards.import'))`);
      const planned = await plan(tx, file, input.setId);
      if ("problem" in planned)
        return { result: { kind: "problem", problem: planned.problem }, audit: null };
      const { existing, changes, fingerprint } = planned;
      if (fingerprint !== input.fingerprint) return { result: { kind: "stale" }, audit: null };

      const setId = existing?.id ?? `standards-${randomUUID()}`;
      const fields = {
        title: file.title,
        notice: file.notice,
        importedAt,
        ...(source.kind === "link" ? { url: source.url } : {}),
      };
      if (existing) await tx.update(set).set(fields).where(eq(set.id, setId));
      else
        await tx.insert(set).values({
          ...fields,
          id: setId,
          schoolId,
          source: source.kind === "csv" ? "csv" : "case",
          sourceId: file.sourceId,
        });
      await inBatches(changes.retired, (batch) =>
        tx
          .update(s)
          .set({ retired: true })
          .where(
            inArray(
              s.id,
              batch.map((x) => x.id),
            ),
          ),
      );
      // Parents come first in the list, so each batch finds the ones it points at.
      await inBatches(
        changes.rows.map((row) => ({ ...row, schoolId, setId })),
        (batch) =>
          tx
            .insert(s)
            .values(batch)
            .onConflictDoUpdate({
              target: s.id,
              set: {
                code: sql`excluded.code`,
                text: sql`excluded.text`,
                subject: sql`excluded.subject`,
                grades: sql`excluded.grades`,
                type: sql`excluded.type`,
                parentId: sql`excluded.parent_id`,
                position: sql`excluded.position`,
                retired: sql`excluded.retired`,
              },
            }),
      );
      const [saved] = await summaries(tx).where(eq(set.id, setId));
      if (!saved) throw new Error("the standard set wasn't saved");
      return {
        result: { kind: "saved", set: toSummary(saved) },
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: setId,
          action: "standards.imported",
          title: file.title,
          source: source.kind,
          added: changes.added.length,
          changed: changes.changed.length,
          returned: changes.returned.length,
          retired: changes.retired.length,
        },
      };
    });
  }),

  setActive: os.standards.setActive.handler(async ({ context, input }) => {
    can.manageStandards(context.viewer);
    const { db, schoolId, viewer } = context;
    const { setId, active } = input;
    return audit.change(db, async (tx) => {
      const [before] = await tx.select().from(set).where(eq(set.id, setId)).for("update");
      if (!before) throw new ORPCError("NOT_FOUND");
      // Only a real change: writing the row makes open pickers load their list again.
      await tx
        .update(set)
        .set({ active })
        .where(and(eq(set.id, setId), ne(set.active, active)));
      return {
        result: { ok: true as const },
        audit:
          before.active === active
            ? null
            : {
                schoolId,
                actorId: viewer.id,
                subjectId: setId,
                action: "standards.switched",
                title: before.title,
                active,
              },
      };
    });
  }),
};
