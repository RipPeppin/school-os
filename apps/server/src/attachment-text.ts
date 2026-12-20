import { and, eq, isNull, sql } from "drizzle-orm";
import { schoolSchema as t, type SchoolConnection } from "./db/index.ts";
import { errorKind, log } from "./log.ts";
import { pdfText, PdfTimeout } from "./pdf-text.ts";
import { MAX_FILE_BYTES, type FileStorage } from "./storage.ts";

const f = t.fileText;
let busy = false;

/** Persist the work before acknowledging the upload. A PDF reader can take seconds,
 * so the person sending it should never have to wait for the worker. */
export async function indexUpload(
  storage: Pick<FileStorage, "get">,
  school: SchoolConnection,
  key: string,
) {
  if (!/\.(?:pdf|txt|csv)$/u.test(key)) return;
  await school.db.insert(f).values({ key }).onConflictDoNothing();
  const pending = indexAttachments(storage, school, key).catch((error: unknown) =>
    log.warn("attachment indexing deferred", { error: errorKind(error) }),
  );
  if (!key.endsWith(".pdf")) await pending;
}

// A null row is a durable work item. Process at most one file per process at a time. If a
// process stops, storage times out or an upload arrives mid-batch, the next sweep resumes.
export async function indexAttachments(
  storage: Pick<FileStorage, "get">,
  school: SchoolConnection,
  key?: string,
) {
  const { schoolId, db } = school;
  if (busy) return;
  busy = true;
  try {
    // Rotate through the backlog even when an older file repeatedly times out. Bound
    // each school's turn so recovery can move on to the other schools on the host.
    const deadline = Date.now() + 15_000;
    const pending = await db
      .select({ key: f.key })
      .from(f)
      .where(and(isNull(f.content), key ? eq(f.key, key) : undefined))
      .orderBy(sql`random()`)
      .limit(64);
    let failed = false;
    async function takeNext(): Promise<void> {
      const item = pending.shift();
      if (!item || Date.now() > deadline) return;
      // Leave a failed read pending without blocking every file behind it.
      const content = await readText(storage, schoolId, item.key).catch((error: unknown) =>
        error instanceof PdfTimeout ? error : undefined,
      );
      if (content === undefined) {
        failed = true;
        return takeNext();
      }
      await db
        .update(f)
        // Retry two slow reads, then leave this file searchable by name. A
        // storage outage never consumes the PDF parser's retry budget.
        .set(
          content instanceof PdfTimeout
            ? {
                timeouts: sql`${f.timeouts}+1`,
                content: sql`case when ${f.timeouts} >= 2 then '' else null end`,
              }
            : { content: content.replaceAll("\0", "") },
        )
        // A prune or another host may have retired this item while we read its bytes.
        .where(and(eq(f.key, item.key), isNull(f.content)));
      return takeNext();
    }
    await takeNext();
    if (failed) throw new Error("Attachment read deferred");
  } finally {
    busy = false;
  }
}

async function readText(storage: Pick<FileStorage, "get">, schoolId: string, key: string) {
  const file = await storage.get(schoolId, key);
  if (!file) return "";
  if (file.size <= MAX_FILE_BYTES) {
    if (file.type === "application/pdf")
      return pdfText(await new Response(file.body).arrayBuffer());
    if (file.type === "text/plain" || file.type === "text/csv")
      return (await new Response(file.body).text()).slice(0, 256_000);
  }
  await file.body.cancel();
  return "";
}
