// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { createRouterClient, ORPCError } from "@orpc/server";
import { refusedWithoutRole, type ApiClient } from "@school-os/contract";
import { DEMO, generateDataset, type Dataset } from "./generate.ts";
import { createHelpers } from "./handlers/helpers.ts";
import { coreHandlers } from "./handlers/core.ts";
import { gradebookHandlers } from "./handlers/gradebook.ts";
import { assignmentsHandlers } from "./handlers/assignments.ts";
import { quizzesHandlers } from "./handlers/quizzes.ts";
import { rubricsHandlers } from "./handlers/rubrics.ts";
import { attendanceHandlers } from "./handlers/attendance.ts";
import { announcementsHandlers } from "./handlers/announcements.ts";
import { discussionsHandlers } from "./handlers/discussions.ts";
import { unitsHandlers } from "./handlers/units.ts";
import { projectsHandlers } from "./handlers/projects.ts";
import { webhooksHandlers } from "./handlers/webhooks.ts";
import { alertsHandlers } from "./handlers/alerts.ts";
import { conferencesHandlers } from "./handlers/conferences.ts";
import { exportsHandlers } from "./handlers/exports.ts";
import { feedbackHandlers } from "./handlers/feedback.ts";
import { importsHandlers } from "./handlers/imports.ts";
import { calendarHandlers } from "./handlers/calendar.ts";
import { messagingHandlers } from "./handlers/messaging.ts";

export { DEMO, TODAY, generateDataset, type Dataset } from "./generate.ts";
export type { FakeContext } from "./handlers/helpers.ts";
export { isUnread } from "./handlers/messaging.ts";

/**
 * The contract answered from memory. `core` follows the viewer (View as); the older procedures
 * still answer as the fake teacher until each area moves to the new model.
 */
export function createFakeRouter(db: Dataset = generateDataset()) {
  const h = createHelpers(db);
  // One handler file per module in handlers/<name>.ts. Add a module with one import and one line here (ADR 0009).
  // A person with no role yet gets no school data (issue 284), the same gate as the server's.
  const gate = h.os.middleware(({ context, path, next }) => {
    const person = db.people.find((p) => p.id === context.viewerId);
    if (person && refusedWithoutRole(person, path)) throw new ORPCError("FORBIDDEN");
    return next();
  });
  return h.os.use(gate).router({
    core: coreHandlers(h),
    gradebook: gradebookHandlers(h),
    assignments: assignmentsHandlers(h),
    quizzes: quizzesHandlers(h),
    rubrics: rubricsHandlers(h),
    attendance: attendanceHandlers(h),
    announcements: announcementsHandlers(h),
    discussions: discussionsHandlers(h),
    units: unitsHandlers(h),
    projects: projectsHandlers(h),
    webhooks: webhooksHandlers(h),
    alerts: alertsHandlers(h),
    conferences: conferencesHandlers(h),
    exports: exportsHandlers(h),
    feedback: feedbackHandlers(h),
    imports: importsHandlers(h),
    calendar: calendarHandlers(h),
    messaging: messagingHandlers(h),
  });
}

/**
 * A client that answers the contract in the browser. `getViewerId` is read on every call,
 * so the View as switch takes effect at once. Default: the demo teacher.
 */
export function createFakeClient(
  options: { getViewerId?: () => string | undefined; englishOnly?: boolean } = {},
): ApiClient {
  const db = generateDataset();
  // Development only: try the app as a school that offers English alone.
  if (options.englishOnly) db.school = { ...db.school, languages: ["en"], defaultLanguage: "en" };
  return createRouterClient(createFakeRouter(db), {
    context: () => ({ viewerId: options.getViewerId?.() ?? DEMO.teacher }),
  });
}
