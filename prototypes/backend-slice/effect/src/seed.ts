// Resets the database and loads generated fake data. Never real people.
import { NodeRuntime } from "@effect/platform-node"
import { getMigrations } from "better-auth/db/migration"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { auth, authPool } from "./auth.ts"
import { MigratorLive, PgLive } from "./db.ts"

const id = (school: number, n: number) => `00000000-0000-4000-a000-${String(school * 1000 + n).padStart(12, "0")}`
export const DEV_PASSWORD = "dev-password-123"

export const ids = (school: 1 | 2) => ({
  school: id(school, 0),
  teacher: id(school, 1),
  teacherEmail: `teacher${school}@school${school}.example.test`,
  classSection: id(school, 2),
  assignments: [id(school, 3), id(school, 4)] as const,
  students: [10, 11, 12, 13, 14].map((n) => id(school, n))
})

const resetSchema = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  yield* sql.unsafe("drop schema public cascade")
  yield* sql.unsafe("create schema public")
}).pipe(Effect.provide(PgLive))

const loadData = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  for (const s of [1, 2] as const) {
    const x = ids(s)
    const signUp = yield* Effect.promise(() =>
      auth.api.signUpEmail({ body: { email: x.teacherEmail, password: DEV_PASSWORD, name: `Teacher ${s}` } })
    )
    yield* sql`insert into school (id, name) values (${x.school}, ${`Fake School ${s}`})`
    yield* sql`insert into person (id, school_id, role, full_name, auth_user_id)
               values (${x.teacher}, ${x.school}, 'teacher', ${`Teacher ${s}`}, ${signUp.user.id})`
    yield* sql`insert into class_section (id, school_id, name, teacher_id)
               values (${x.classSection}, ${x.school}, ${`Class ${s}A`}, ${x.teacher})`
    for (const [i, student] of x.students.entries()) {
      yield* sql`insert into person (id, school_id, role, full_name)
                 values (${student}, ${x.school}, 'student', ${`Student ${s}-${i + 1}`})`
      yield* sql`insert into enrolment (school_id, class_section_id, student_id)
                 values (${x.school}, ${x.classSection}, ${student})`
    }
    for (const [i, a] of x.assignments.entries()) {
      yield* sql`insert into assignment (id, school_id, class_section_id, title, max_points)
                 values (${a}, ${x.school}, ${x.classSection}, ${`Quiz ${i + 1}`}, ${i === 0 ? 10 : 100})`
    }
  }
})

export const seed = Effect.gen(function*() {
  yield* resetSchema
  yield* Effect.promise(() => getMigrations(auth.options).then((m) => m.runMigrations()))
  yield* Layer.build(MigratorLive).pipe(Effect.scoped, Effect.provide(PgLive))
  yield* loadData.pipe(Effect.provide(PgLive))
})

if (import.meta.main) {
  seed.pipe(Effect.ensuring(Effect.promise(() => authPool.end())), NodeRuntime.runMain)
}
