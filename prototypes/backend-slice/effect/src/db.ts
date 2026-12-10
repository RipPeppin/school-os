import { NodeServices } from "@effect/platform-node"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { Effect, Layer, Redacted } from "effect"
import { SqlClient } from "effect/sql"

export const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://postgres:proto@127.0.0.1:55432/effect"

export const PgLive = PgClient.layer({ url: Redacted.make(DATABASE_URL) })

const migrations = {
  "0001_core": Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    // sql-pg uses prepared statements, so one statement per call.
    const ddl = `
      create table school (id uuid primary key, name text not null);
      create table person (
        id uuid primary key,
        school_id uuid not null references school(id),
        role text not null check (role in ('teacher', 'student')),
        full_name text not null,
        auth_user_id text unique
      );
      create table class_section (
        id uuid primary key,
        school_id uuid not null references school(id),
        name text not null,
        teacher_id uuid not null references person(id)
      );
      create table enrolment (
        school_id uuid not null references school(id),
        class_section_id uuid not null references class_section(id),
        student_id uuid not null references person(id),
        primary key (class_section_id, student_id)
      );
      create table assignment (
        id uuid primary key,
        school_id uuid not null references school(id),
        class_section_id uuid not null references class_section(id),
        title text not null,
        max_points integer not null check (max_points > 0)
      );
      create table grade (
        school_id uuid not null references school(id),
        assignment_id uuid not null references assignment(id),
        student_id uuid not null references person(id),
        score double precision not null,
        updated_at timestamptz not null default now(),
        primary key (assignment_id, student_id)
      );
      create table notification (
        id bigserial primary key,
        school_id uuid not null references school(id),
        person_id uuid not null references person(id),
        kind text not null,
        body text not null,
        created_at timestamptz not null default now()
      );
      create table job (
        id bigserial primary key,
        school_id uuid not null references school(id),
        kind text not null,
        payload jsonb not null,
        status text not null default 'pending',
        attempts integer not null default 0,
        last_error text,
        created_at timestamptz not null default now()
      );
      create index job_pending on job (id) where status = 'pending';
    `
    for (const stmt of ddl.split(";").filter((x) => x.trim())) yield* sql.unsafe(stmt)
  })
}

export const MigratorLive = PgMigrator.layer({ loader: PgMigrator.fromRecord(migrations) }).pipe(
  Layer.provide(NodeServices.layer)
)

/** Database client with migrations applied. */
export const SqlLive = MigratorLive.pipe(Layer.provideMerge(PgLive))
