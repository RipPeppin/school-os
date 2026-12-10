import { NodeHttpServer, NodeRuntime } from "@effect/platform-node"
import { Effect, Layer, Option, Redacted, Schedule, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { SqlClient, SqlSchema } from "effect/sql"
import { createServer } from "node:http"
import { Api, Authentication, CurrentTeacher, Grade, NotFound, Roster, ScoreOutOfRange, Student, Unauthorized } from "./api.ts"
import { auth } from "./auth.ts"
import { SqlLive } from "./db.ts"

// ---- auth middleware: Better Auth session (bearer) -> teacher person row ----
const AuthenticationLive = Layer.effect(
  Authentication,
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const findTeacher = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: Schema.Struct({ id: Schema.String, school_id: Schema.String }),
      execute: (userId) => sql`select id, school_id from person where auth_user_id = ${userId} and role = 'teacher'`
    })
    const unauthorized = new Unauthorized({ message: "Sign in required" })
    return Authentication.of({
      bearer: Effect.fn(function*(httpEffect, { credential }) {
        const session = yield* Effect.tryPromise(() =>
          auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${Redacted.value(credential)}` }) })
        ).pipe(Effect.orElseSucceed(() => null))
        if (!session) return yield* unauthorized
        const teacher = yield* findTeacher(session.user.id).pipe(Effect.orDie)
        if (Option.isNone(teacher)) return yield* unauthorized
        return yield* Effect.provideService(httpEffect, CurrentTeacher, {
          personId: teacher.value.id,
          schoolId: teacher.value.school_id
        })
      })
    })
  })
)

// ---- handlers ----
const ClassesLive = HttpApiBuilder.group(Api, "classes", Effect.fn(function*(handlers) {
  const sql = yield* SqlClient.SqlClient

  const findClass = SqlSchema.findOneOption({
    Request: Schema.Struct({ classId: Schema.String, schoolId: Schema.String, teacherId: Schema.String }),
    Result: Schema.Struct({ id: Schema.String, name: Schema.String }),
    // Scoped by school and teacher: another school's class looks exactly like a missing one.
    execute: (r) =>
      sql`select id, name from class_section
          where id::text = ${r.classId} and school_id = ${r.schoolId} and teacher_id = ${r.teacherId}`
  })
  const findStudents = SqlSchema.findAll({
    Request: Schema.Struct({ classId: Schema.String, schoolId: Schema.String }),
    Result: Student,
    execute: (r) =>
      sql`select p.id, p.full_name from enrolment e join person p on p.id = e.student_id
          where e.class_section_id = ${r.classId} and e.school_id = ${r.schoolId} order by p.full_name`
  })
  const findAssignment = SqlSchema.findOneOption({
    Request: Schema.Struct({ assignmentId: Schema.String, studentId: Schema.String, schoolId: Schema.String, teacherId: Schema.String }),
    Result: Schema.Struct({ max_points: Schema.Number, title: Schema.String }),
    execute: (r) =>
      sql`select a.max_points, a.title from assignment a
          join class_section c on c.id = a.class_section_id
          join enrolment e on e.class_section_id = c.id and e.student_id::text = ${r.studentId}
          where a.id::text = ${r.assignmentId} and a.school_id = ${r.schoolId} and c.teacher_id = ${r.teacherId}`
  })

  return handlers.handleAll({
    roster: Effect.fn(function*({ params }) {
      const me = yield* CurrentTeacher
      const cls = yield* findClass({ classId: params.classId, schoolId: me.schoolId, teacherId: me.personId }).pipe(Effect.orDie)
      if (Option.isNone(cls)) return yield* new NotFound({ message: "Class not found" })
      const students = yield* findStudents({ classId: cls.value.id, schoolId: me.schoolId }).pipe(Effect.orDie)
      return new Roster({ class_section_id: cls.value.id, class_name: cls.value.name, students })
    }),
    saveGrade: Effect.fn(function*({ payload }) {
      const me = yield* CurrentTeacher
      const a = yield* findAssignment({
        assignmentId: payload.assignment_id,
        studentId: payload.student_id,
        schoolId: me.schoolId,
        teacherId: me.personId
      }).pipe(Effect.orDie)
      if (Option.isNone(a)) return yield* new NotFound({ message: "Assignment or student not found" })
      if (payload.score > a.value.max_points) {
        return yield* new ScoreOutOfRange({ score: payload.score, max_points: a.value.max_points })
      }
      // Grade upsert and job enqueue commit together (transactional outbox).
      yield* sql.withTransaction(Effect.gen(function*() {
        yield* sql`insert into grade (school_id, assignment_id, student_id, score)
                   values (${me.schoolId}, ${payload.assignment_id}, ${payload.student_id}, ${payload.score})
                   on conflict (assignment_id, student_id)
                   do update set score = excluded.score, updated_at = now()`
        const jobPayload = JSON.stringify({ student_id: payload.student_id, title: a.value.title, score: payload.score })
        yield* sql`insert into job (school_id, kind, payload) values (${me.schoolId}, 'grade_posted', ${jobPayload}::jsonb)`
      })).pipe(Effect.orDie)
      return new Grade({ ...payload, max_points: a.value.max_points })
    })
  })
}))

// ---- background job: Postgres-backed queue drained by an Effect fiber ----
const GradePosted = Schema.Struct({ student_id: Schema.String, title: Schema.String, score: Schema.Number })

export const runJobsOnce = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  return yield* sql.withTransaction(Effect.gen(function*() {
    const jobs = yield* sql<{ id: string; school_id: string; payload: unknown }>`
      select id, school_id, payload from job where status = 'pending'
      order by id limit 20 for update skip locked`
    for (const job of jobs) {
      const p = yield* Schema.decodeUnknownEffect(GradePosted)(job.payload)
      yield* sql`insert into notification (school_id, person_id, kind, body)
                 values (${job.school_id}, ${p.student_id}, 'grade_posted', ${`Grade posted: ${p.title} (${p.score})`})`
      yield* sql`update job set status = 'done', attempts = attempts + 1 where id = ${job.id}`
    }
    return jobs.length
  }))
})

// shortcut: one in-process poller, no retry/backoff or dead-letter; upgrade to effect/workflow or a real queue when jobs grow.
const JobWorkerLive = Layer.effectDiscard(
  runJobsOnce.pipe(
    Effect.catchCause((cause) => Effect.logError("job batch failed", cause)),
    Effect.repeat(Schedule.spaced("200 millis")),
    Effect.forkScoped
  )
)

// ---- Better Auth's own routes (/api/auth/*), mounted as a raw web handler ----
const AuthRoutes = HttpRouter.add("*", "/api/auth/*", (request) =>
  HttpServerRequest.toWeb(request).pipe(
    Effect.flatMap((web) => Effect.promise(() => auth.handler(web))),
    Effect.map((res) => HttpServerResponse.fromWeb(res)),
    Effect.orDie
  ))

const ApiRoutes = HttpApiBuilder.layer(Api, { openapiPath: "/openapi.json" }).pipe(
  Layer.provide(ClassesLive),
  Layer.provide(AuthenticationLive)
)

export const makeServer = (port: number) =>
  Layer.mergeAll(HttpRouter.serve(Layer.mergeAll(ApiRoutes, AuthRoutes)), JobWorkerLive).pipe(
    Layer.provide(SqlLive),
    Layer.provide(NodeHttpServer.layer(createServer, { port }))
  )

if (import.meta.main) {
  Layer.launch(makeServer(Number(process.env.PORT ?? 7102))).pipe(NodeRuntime.runMain)
}
