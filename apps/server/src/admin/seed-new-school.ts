// A school as the host hands it over on its first day: its year set, one Principal and nobody else
// (docs/deploy.md#first-install). For the browser check that moves a school in from its own files.
// `node seed-new-school.ts <hostname> <database>`; it drops that database first. Run seed.ts before it.
import { PersonId } from "@school-os/contract";
import { eq } from "drizzle-orm";
import { addSchool } from "./lifecycle.ts";
import { addPrincipal } from "./people.ts";
import { config } from "../config.ts";
import { setupSchool } from "../setup.ts";
import { closeAll, CONTROL_DATABASE_URL, controlDb, controlSchema, schoolDb } from "../db/index.ts";
import { dropDatabase } from "../db/migrate.ts";
import * as t from "../db/school-schema.ts";

const [hostname, database] = process.argv.slice(2);
if (!config.dev || !hostname || !database)
  throw new Error("Development only: seed-new-school.ts <hostname> <database>");

const id = "new-school";
const databaseUrl = Object.assign(new URL(CONTROL_DATABASE_URL), { pathname: `/${database}` }).href;
await controlDb.delete(controlSchema.school).where(eq(controlSchema.school.id, id));
await dropDatabase(databaseUrl);

// What the host runs: add-school, add-principal, then setup with the school's time zone and quarters.
await addSchool({ id, hostname, name: "New School", databaseUrl });
const { person } = await addPrincipal({
  school: id,
  email: "head@example.com",
  givenName: "Amina",
  familyName: "Principal",
});
const db = schoolDb(databaseUrl);
await setupSchool(db, id, {
  timeZone: "America/New_York",
  gradingPeriods: [
    { id: "q1", name: "Quarter 1", startsOn: "2026-08-17", endsOn: "2026-10-23" },
    { id: "q2", name: "Quarter 2", startsOn: "2026-10-26", endsOn: "2027-01-15" },
  ],
});
// The development sign-in lists the Principal.
await db.insert(t.devViewer).values({ personId: PersonId.parse(person.id), position: 0 });
await closeAll();
