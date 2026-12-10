// `pnpm db:seed`: loads the generated fake school into its own database and registers it in the
// control database for the host "localhost". Fake data only; it wipes that school's database first.
import { DEMO, generateDataset } from "@school-os/fake-data";
import { sql } from "drizzle-orm";
import { config } from "../config.ts";
import { closeAll, CONTROL_DATABASE_URL, controlDb, controlSchema, schoolDb } from "./index.ts";
import { ensureDatabase, migrateControl, migrateSchool } from "./migrate.ts";
import * as t from "./school-schema.ts";

const fakeSchoolUrl = () => {
  const url = new URL(CONTROL_DATABASE_URL);
  url.pathname = "/school_os_fake";
  return url.toString();
};

export async function seed({
  hostname = config.SEED_HOSTNAME ?? "localhost",
  databaseUrl = config.SEED_DATABASE_URL ?? fakeSchoolUrl(),
} = {}) {
  // The same default seed as the fake client, so IDs match in the browser and on the server.
  const data = generateDataset();
  await migrateControl();
  await ensureDatabase(databaseUrl);
  await controlDb
    .insert(controlSchema.school)
    .values({ id: data.school.id, hostname, databaseUrl })
    .onConflictDoUpdate({ target: controlSchema.school.id, set: { hostname, databaseUrl } });
  await migrateSchool(databaseUrl);

  const { gradingPeriods, ...school } = data.school;
  await schoolDb(databaseUrl).transaction(async (tx) => {
    await tx.execute(
      sql`truncate dev_viewer, cover_grant, section_member, section, guardianship, family_member, family, person, grading_period, school cascade`,
    );
    await tx.insert(t.school).values(school);
    await tx
      .insert(t.gradingPeriod)
      .values(gradingPeriods.map((p) => ({ ...p, schoolId: school.id })));
    await tx.insert(t.person).values(data.people);
    await tx
      .insert(t.family)
      .values(data.families.map(({ id, schoolId, name }) => ({ id, schoolId, name })));
    await tx.insert(t.familyMember).values(
      data.families.flatMap((f) => [
        ...f.guardianIds.map((personId) => ({
          familyId: f.id,
          personId,
          kind: "guardian" as const,
        })),
        ...f.studentIds.map((personId) => ({
          familyId: f.id,
          personId,
          kind: "student" as const,
        })),
      ]),
    );
    await tx.insert(t.guardianship).values(data.guardianships);
    await tx
      .insert(t.section)
      .values(data.sections.map(({ teacherIds: _t, studentIds: _s, ...s }) => s));
    await tx.insert(t.sectionMember).values(
      data.sections.flatMap((s) => [
        ...s.teacherIds.map((personId) => ({
          sectionId: s.id,
          personId,
          kind: "teacher" as const,
        })),
        ...s.studentIds.map((personId) => {
          const e = data.enrolments.find((x) => x.sectionId === s.id && x.studentId === personId);
          return {
            sectionId: s.id,
            personId,
            kind: "student" as const,
            startsOn: e?.startsOn,
            endsOn: e?.endsOn,
          };
        }),
      ]),
    );
    if (data.coverGrants.length > 0) await tx.insert(t.coverGrant).values(data.coverGrants);
    await tx
      .insert(t.devViewer)
      .values(Object.values(DEMO).map((personId, position) => ({ personId, position })));
  });
  return data;
}

if (import.meta.main) {
  const data = await seed();
  console.log(
    `Seeded ${data.school.name}: ${data.people.length} people, ${data.sections.length} classes`,
  );
  await closeAll();
}
