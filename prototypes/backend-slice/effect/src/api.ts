// Shared contract: imported by the server and the typed client. No server code here.
import { Context, Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSecurity, OpenApi } from "effect/http-api"

export class Student extends Schema.Class<Student>("Student")({
  id: Schema.String,
  full_name: Schema.String
}) {}

export class Roster extends Schema.Class<Roster>("Roster")({
  class_section_id: Schema.String,
  class_name: Schema.String,
  students: Schema.Array(Student)
}) {}

export const SaveGrade = Schema.Struct({
  assignment_id: Schema.String,
  student_id: Schema.String,
  score: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0))
})

export class Grade extends Schema.Class<Grade>("Grade")({
  assignment_id: Schema.String,
  student_id: Schema.String,
  score: Schema.Number,
  max_points: Schema.Number
}) {}

export class Unauthorized extends Schema.TaggedError<Unauthorized>()("Unauthorized", {
  message: Schema.String
}, { httpApiStatus: 401 }) {}

export class NotFound extends Schema.TaggedError<NotFound>()("NotFound", {
  message: Schema.String
}, { httpApiStatus: 404 }) {}

export class ScoreOutOfRange extends Schema.TaggedError<ScoreOutOfRange>()("ScoreOutOfRange", {
  score: Schema.Number,
  max_points: Schema.Number
}, { httpApiStatus: 422 }) {}

export interface Teacher {
  readonly personId: string
  readonly schoolId: string
}
export class CurrentTeacher extends Context.Service<CurrentTeacher, Teacher>()("school-os/CurrentTeacher") {}

export class Authentication extends HttpApiMiddleware.Service<Authentication, {
  provides: CurrentTeacher
  requires: never
}>()("school-os/Authentication", {
  security: { bearer: HttpApiSecurity.bearer },
  error: Unauthorized
}) {}

export class ClassesGroup extends HttpApiGroup.make("classes")
  .add(
    HttpApiEndpoint.get("roster", "/classes/:classId/roster", {
      params: { classId: Schema.String },
      success: Roster,
      error: NotFound
    }),
    HttpApiEndpoint.put("saveGrade", "/grades", {
      payload: SaveGrade,
      success: Grade,
      error: [NotFound, ScoreOutOfRange]
    })
  )
  .middleware(Authentication)
{}

export class Api extends HttpApi.make("school-os")
  .add(ClassesGroup)
  .annotateMerge(OpenApi.annotations({ title: "school-os backend slice (Effect)" }))
{}
