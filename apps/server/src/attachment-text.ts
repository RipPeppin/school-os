import { and, eq, isNull } from "drizzle-orm";
import { schoolSchema as t, type SchoolConnection } from "./db/index.ts";
import { pdfText } from "./pdf-text.ts";
import { MAX_FILE_BYTES, type FileStorage } from "./storage.ts";

const f = t.fileText;
let busy = false;

// A null row is a durable work item. Process at most one file per host at a time. If a
// process stops, storage times out or an upload arrives mid-batch, the next sweep resumes.
export async function indexAttachments(
  storage: FileStorage,
  school: SchoolConnection,
  key?: string,
) {
  const { schoolId, db } = school;
  if (key) {
    if (!/\.(?:pdf|txt|csv)$/u.test(key)) return;
    await db.insert(f).values({ key }).onConflictDoNothing();
  }
  if (busy) return;
  busy = true;
  try {
    const pending = await db
      .select({ key: f.key })
      .from(f)
      .where(and(isNull(f.content), key ? eq(f.key, key) : undefined))
      .orderBy(f.key)
      .limit(8);
    async function takeNext(): Promise<void> {
      const item = pending.shift();
      if (!item) return;
      const file = await storage.get(schoolId, item.key);
      let content = "";
      if (file && file.size <= MAX_FILE_BYTES) {
        if (file.type === "application/pdf")
          content = await pdfText(await new Response(file.body).arrayBuffer());
        else if (file.type === "text/plain" || file.type === "text/csv")
          content = (await new Response(file.body).text()).slice(0, 256_000);
        else await file.body.cancel();
      } else if (file) await file.body.cancel();
      await db
        .update(f)
        .set({ content: content.replaceAll("\0", "") })
        // A prune or another host may have retired this item while we read its bytes.
        .where(and(eq(f.key, item.key), isNull(f.content)));
      return takeNext();
    }
    await takeNext();
  } finally {
    busy = false;
  }
}
