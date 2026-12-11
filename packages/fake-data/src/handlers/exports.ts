import { buildOneRoster } from "@school-os/contract";
import { type Dataset } from "../generate.ts";
import { type Helpers } from "./helpers.ts";

/**
 * The kinds in the full export, listed so a new kind stays out until someone adds it. Left out as on the
 * server: private message threads, alerts that name them, and webhooks (signing secrets, payloads).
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
    full: os.exports.full.handler(({ context }) => {
      admin.principalOnly(viewer(context));
      return Object.fromEntries(
        FULL_EXPORT.map((name) => [`${name}.json`, JSON.stringify(db[name], null, 2)]),
      );
    }),
  };
}
