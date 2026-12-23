// Whether a student handed work in after a teacher marked it missing. The result keeps the hand-in its score
// and late penalty come from, so this asks the hand-ins themselves: the submission or the quiz's attempts.
import { sql } from "drizzle-orm";
import { schoolSchema as t } from "./db/index.ts";

const r = t.result;
/**
 * For a `result` row whose status is missing: the latest hand-in is newer than the mark. The one rule for
 * the teacher's "turned in" count, the student's to-do list and their class page (issue 893).
 */
export const handedInSinceMissing = sql<boolean>`coalesce(greatest(
  (select s.submitted_at from ${t.submission} s
    where s.line_item_id = ${r}.line_item_id and s.student_id = ${r}.student_id),
  (select max(a.submitted_at) from ${t.quizAttempt} a
    where a.line_item_id = ${r}.line_item_id and a.student_id = ${r}.student_id)
) > coalesce(${r}.graded_at, ''), false)`;
