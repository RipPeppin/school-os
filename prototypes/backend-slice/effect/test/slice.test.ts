import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer, Schedule } from "effect"
import { SqlClient } from "effect/sql"
import { makeClient } from "../src/client.ts"
import { PgLive } from "../src/db.ts"
import { DEV_PASSWORD, ids, seed } from "../src/seed.ts"
import { makeServer } from "../src/server.ts"

const PORT = 7112
const BASE = `http://127.0.0.1:${PORT}`

// Seed first, then start the real server (HTTP + job worker) against the seeded database.
const TestLive = Layer.mergeAll(makeServer(PORT), PgLive).pipe(
  Layer.provideMerge(Layer.effectDiscard(seed))
)

const signIn = (email: string) =>
  Effect.promise(async () => {
    const res = await fetch(`${BASE}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify({ email, password: DEV_PASSWORD })
    })
    const token = res.headers.get("set-auth-token")
    if (!res.ok || !token) throw new Error(`sign-in failed: ${res.status}`)
    return token
  })

const A = ids(1)
const B = ids(2)

describe("backend slice", () => {
  // Real clock: the job worker and the polling below use Schedule.spaced, which TestClock would freeze.
  layer(TestLive, { timeout: 60_000, excludeTestServices: true })((it) => {
    it.effect("roster happy path", () =>
      Effect.gen(function*() {
        const client = yield* makeClient(BASE, yield* signIn(A.teacherEmail))
        const roster = yield* client.classes.roster({ params: { classId: A.classSection } })
        assert.strictEqual(roster.class_name, "Class 1A")
        assert.strictEqual(roster.students.length, 5)
        assert.strictEqual(roster.students[0]!.full_name, "Student 1-1")
      }))

    it.effect("cross-school roster denied (404)", () =>
      Effect.gen(function*() {
        const client = yield* makeClient(BASE, yield* signIn(B.teacherEmail))
        const err = yield* client.classes.roster({ params: { classId: A.classSection } }).pipe(Effect.flip)
        assert.strictEqual(err._tag, "NotFound")
      }))

    it.effect("unauthenticated denied (401)", () =>
      Effect.gen(function*() {
        const noToken = yield* Effect.promise(() => fetch(`${BASE}/classes/${A.classSection}/roster`))
        assert.strictEqual(noToken.status, 401)
        const client = yield* makeClient(BASE, "not-a-real-token")
        const err = yield* client.classes.roster({ params: { classId: A.classSection } }).pipe(Effect.flip)
        assert.strictEqual(err._tag, "Unauthorized")
      }))

    it.effect("grade validation rejects bad scores", () =>
      Effect.gen(function*() {
        const token = yield* signIn(A.teacherEmail)
        const client = yield* makeClient(BASE, token)
        const tooHigh = yield* client.classes.saveGrade({
          payload: { assignment_id: A.assignments[0], student_id: A.students[0], score: 11 }
        }).pipe(Effect.flip)
        assert.strictEqual(tooHigh._tag, "ScoreOutOfRange")
        // Negative score fails schema validation on the server (raw request; the typed client would refuse to encode it).
        const negative = yield* Effect.promise(() =>
          fetch(`${BASE}/grades`, {
            method: "PUT",
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body: JSON.stringify({ assignment_id: A.assignments[0], student_id: A.students[0], score: -1 })
          })
        )
        assert.strictEqual(negative.status, 400)
        // Another school's assignment is invisible.
        const crossSchool = yield* client.classes.saveGrade({
          payload: { assignment_id: B.assignments[0], student_id: B.students[0], score: 5 }
        }).pipe(Effect.flip)
        assert.strictEqual(crossSchool._tag, "NotFound")
      }))

    it.effect("grade saved (upsert) and job writes a notification", () =>
      Effect.gen(function*() {
        const sql = yield* SqlClient.SqlClient
        const client = yield* makeClient(BASE, yield* signIn(A.teacherEmail))
        const payload = { assignment_id: A.assignments[1], student_id: A.students[1], score: 80 }
        yield* client.classes.saveGrade({ payload })
        const saved = yield* client.classes.saveGrade({ payload: { ...payload, score: 92.5 } })
        assert.strictEqual(saved.score, 92.5)

        const rows = yield* sql<{ score: number; school_id: string }>`
          select score, school_id from grade where assignment_id = ${payload.assignment_id} and student_id = ${payload.student_id}`
        assert.deepStrictEqual(rows.map((r) => [r.score, r.school_id]), [[92.5, A.school]])

        // The worker fiber polls every 200 ms; wait for both jobs to be processed.
        const notes = yield* sql<{ body: string; school_id: string }>`
          select body, school_id from notification where person_id = ${payload.student_id} order by id`.pipe(
          Effect.filterOrFail((r) => r.length === 2),
          Effect.retry({ schedule: Schedule.spaced("100 millis"), times: 50 })
        )
        assert.strictEqual(notes[1]!.body, "Grade posted: Quiz 2 (92.5)")
        assert.strictEqual(notes[1]!.school_id, A.school)
      }))
  })
})
