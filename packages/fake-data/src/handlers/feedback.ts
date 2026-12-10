import { type Helpers } from "./helpers.ts";

export function feedbackHandlers(h: Helpers) {
  const { db, os, viewer, admin } = h;
  return {
    send: os.feedback.send.handler(({ context, input }) => {
      const person = viewer(context);
      const id = `feedback-${db.feedback.length + 1}`;
      db.feedback.push({
        id,
        schoolId: db.school.id,
        at: admin.stamp(),
        personId: person.id,
        personName: `${person.givenName} ${person.familyName}`,
        ...input,
      });
      return { id };
    }),
    list: os.feedback.list.handler(({ context }) => {
      admin.principalOnly(viewer(context));
      return db.feedback.toReversed();
    }),
  };
}
