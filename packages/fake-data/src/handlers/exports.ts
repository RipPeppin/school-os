import { buildOneRoster } from "@school-os/contract";
import { type Helpers } from "./helpers.ts";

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
      // The fake school has no sign-in secrets; webhook endpoints hold signing secrets, so they stay out.
      const { webhookEndpoints: _secrets, ...records } = db;
      return Object.fromEntries(
        Object.entries(records).map(([name, rows]) => [
          `${name}.json`,
          JSON.stringify(rows, null, 2),
        ]),
      );
    }),
  };
}
