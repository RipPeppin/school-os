// One version for everything an editor's form overwrites, so an older editor can't save over newer
// changes unasked (issue 739). `form` names those columns, and only those: a column the form
// doesn't write, such as a unit's position, would refuse saves that lose nothing.
import { ORPCError } from "@orpc/server";
import { eq, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { SchoolDb } from "./db/index.ts";

type Form = Record<string, PgColumn>;
const stored = (form: Form) =>
  sql`jsonb_build_array(${sql.join(Object.values(form), sql.raw(", "))})`;

/** Select it with the record, in one query, so the two always match. For the class's staff only. */
export const versionOf = (form: Form) => sql<string>`md5(${stored(form)}::text)`;

/**
 * Locks the record until the transaction ends and refuses the save if it changed since `version`,
 * unless it already holds what is `sent`: then an earlier save landed and only its reply was lost.
 * Check first that the person may change the record: the refusal names its version.
 */
export async function refuseStale<F extends Form>(
  tx: SchoolDb,
  form: F,
  [idColumn, id]: [PgColumn, string],
  sent: { [K in keyof F]?: unknown },
  version: string,
) {
  // Compared as jsonb, which ignores the order of keys.
  const mine = JSON.stringify(Object.keys(form).map((name) => sent[name]));
  const [now] = await tx
    .select({
      version: versionOf(form),
      same: sql<boolean>`${stored(form)} = ${mine}::jsonb`,
    })
    .from(idColumn.table)
    .where(eq(idColumn, id))
    .for("update");
  // Deleted meanwhile.
  if (!now) throw new ORPCError("NOT_FOUND");
  if (now.version !== version && !now.same)
    throw new ORPCError("BAD_REQUEST", {
      message: "This changed since you read it.",
      data: { reason: "recordChanged", version: now.version },
    });
}
