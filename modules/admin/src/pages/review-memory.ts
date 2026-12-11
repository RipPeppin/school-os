// An interrupted import (closed tab, lost connection) saves nothing, but the office's review choices
// stay on the device as a draft, so choosing the same file again picks up where they left off (#22).
import { ClassroomDecisions, DECISIONS, type Decision } from "@school-os/contract";

const isDecision = (v: unknown): v is Decision => DECISIONS.some((d) => d === v);

/** Names one file read with one column mapping, without keeping the file's contents. */
export async function fingerprint(csv: string, mapping: Record<string, string>) {
  const bytes = new TextEncoder().encode(JSON.stringify([csv, mapping]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The draft text for a file's choices so far. */
export const savedReview = (file: string, decisions: Record<string, Decision>) =>
  JSON.stringify({ file, decisions });

/** The saved choices for this file that still match one of its uncertain cases. */
export function restoreDecisions(
  saved: string,
  file: string,
  ids: readonly string[],
): Record<string, Decision> {
  let raw: unknown;
  try {
    raw = JSON.parse(saved);
  } catch {
    return {};
  }
  if (typeof raw !== "object" || raw === null || !("file" in raw) || raw.file !== file) return {};
  const decisions: unknown = "decisions" in raw ? raw.decisions : undefined;
  if (typeof decisions !== "object" || decisions === null) return {};
  return Object.fromEntries(
    Object.entries(decisions).filter(
      (e): e is [string, Decision] => ids.includes(e[0]) && isDecision(e[1]),
    ),
  );
}

/** A Classroom import's saved choices (one draft per class and section), or none if they can't be read. */
export function restoreClassroom(saved: string): ClassroomDecisions {
  try {
    return ClassroomDecisions.catch([]).parse(JSON.parse(saved));
  } catch {
    return [];
  }
}
