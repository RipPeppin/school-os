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
  };
}
