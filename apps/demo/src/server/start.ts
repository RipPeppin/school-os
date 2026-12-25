// The school-os server (apps/server), run in this worker as main.ts runs it on a host: the same
// routes, permissions and queries. What main.ts connects to the outside world stays unconnected.
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { app, setNotifications } from "@school-os/server/app.ts";
import { schoolById, schoolForHost } from "@school-os/server/db/index.ts";
import { sendGroupMessages } from "@school-os/server/groups.ts";
import { createNotifications } from "@school-os/server/notifications.ts";
import { deliverDue } from "@school-os/server/staff-hub/scheduled.ts";
import type { Answer, Call } from "../protocol.ts";
import { ORIGIN } from "./cookies.ts";
import { alone, openDatabase } from "./pg.ts";

type Files = { school: Blob; postgres: BufferSource; postgresFiles: Blob };

export async function startServer({ school, postgres, postgresFiles }: Files) {
  openDatabase(
    await PGlite.create({
      extensions: { pg_trgm },
      loadDataDir: school,
      pgliteWasmModule: await WebAssembly.compile(postgres),
      fsBundle: postgresFiles,
    }),
  );
  // Everything is loaded. From here on nothing leaves the demo, whatever a visitor clicks.
  globalThis.fetch = () => Promise.reject(new TypeError("The demo sends nothing."));

  // Notices reach the school's own screens; no copy goes out by email, push or SMS.
  const notifications = createNotifications({
    schoolFor: schoolById,
    enqueue: async () => {},
    email: async () => {},
    signInLink: async () => "",
  });
  setNotifications(notifications);
  const cedarHill = await schoolForHost(new URL(ORIGIN).hostname);
  if (!cedarHill) throw new Error("The demo's data has no school.");
  // As main.ts does: scheduled messages and new group members' family messages go out when due.
  setInterval(() => {
    void deliverDue(cedarHill).catch(() => {});
    void sendGroupMessages(cedarHill, notifications).catch(() => {});
  }, 30_000);

  return {
    async answer({ id, method, path, headers, body }: Call): Promise<Answer> {
      const response = await app.fetch(
        new Request(`${ORIGIN}${path}`, { method, headers, ...(body && { body }) }),
      );
      return {
        id,
        status: response.status,
        headers: [...response.headers],
        body: await response.arrayBuffer(),
      };
    },
    /** The whole database as one file, or undefined when nothing changed since `position`. */
    snapshot: (position: string | undefined) =>
      alone(async (db) => {
        const at = async () => {
          const { rows } = await db.query<{ at: string }>(
            "select pg_current_wal_insert_lsn()::text as at",
          );
          return rows[0]?.at ?? "";
        };
        if ((await at()) === position) return undefined;
        const file = await db.dumpDataDir("none");
        return { file, position: await at() };
      }),
  };
}
