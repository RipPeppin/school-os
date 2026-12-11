import { buildOneRoster } from "@school-os/contract";
import { type Dataset } from "../generate.ts";
import { type Helpers } from "./helpers.ts";

/**
 * The kinds in the full export, listed so a new kind stays out until someone adds it. Left out as on the
 * server: alerts and webhooks (signing secrets, payloads). Private message threads, and the reasons given for
 * opening or exporting them, go in only with a reason for including them, which the audit log records.
 */
const FULL_EXPORT = [
  "school",
  "people",
  "families",
  "guardianships",
  "sections",
  "enrolments",
  "coverGrants",
  "categories",
  "lineItems",
  "results",
  "submissions",
  "dueDates",
  "attendance",
  "announcements",
  "discussions",
  "discussionReplies",
  "units",
  "syllabi",
  "quizzes",
  "rubrics",
  "events",
  "conferenceSlots",
  "projects",
  "auditLog",
  "finalGrades",
  "gradingRules",
  "feedback",
  "importRefs",
] as const satisfies readonly (keyof Dataset)[];

export function exportsHandlers(h: Helpers) {
  const { db, os, viewer, admin } = h;
  return {
    oneRoster: os.exports.oneRoster.handler(({ context, input }) => {
      admin.principalOnly(viewer(context));
      // The real module also writes this to the disclosure log (ADR 0007) and pushes by SFTP (#35).
      return buildOneRoster(db, input);
    }),
    full: os.exports.full.handler(({ context, input }) => {
      const me = viewer(context);
      admin.principalOnly(me);
      const reason = input?.messagesReason;
      const kinds = reason ? [...FULL_EXPORT, "threads" as const] : FULL_EXPORT;
      const records = (name: (typeof kinds)[number]) =>
        name === "auditLog" && !reason
          ? db.auditLog
              .filter((e) => e.action !== "thread.opened")
              // An earlier export's reason can name a pupil or quote a message too.
              .map((e) => (e.action === "records.exported" ? { ...e, reason: undefined } : e))
          : db[name];
      const files = Object.fromEntries(
        kinds.map((name) => [`${name}.json`, JSON.stringify(records(name), null, 2)]),
      );
      db.auditLog.push({
        id: `audit-${db.auditLog.length + 1}`,
        schoolId: db.school.id,
        at: admin.stamp(),
        actorId: me.id,
        subjectId: db.school.id,
        action: "records.exported",
        format: "full",
        includes: ["email", "parents", ...(reason ? (["messages"] as const) : [])],
        ...(reason && { reason }),
        files: Object.keys(files).toSorted(),
      });
      return files;
    }),
  };
}
