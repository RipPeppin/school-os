import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";
import { IsoDate, IsoDateTime, SchoolScoped } from "../record.ts";
import { AuditEntry } from "../audit-entry.ts";
import { ProjectVisibility } from "../projects.ts";
import { Person, PersonId, ProjectStage } from "../schemas.ts";

// shortcut: a fixed label set, so each has a tint that passes contrast; make labels per school if schools ask.
export const ProjectLabel = z.enum(["urgent", "event", "admin", "facilities", "fundraising"]);

/** Staff work such as an event, a trip or accreditation (#31). Never student details. */
export const Project = SchoolScoped.extend({
  title: z.string(),
  description: z.string().optional(),
  stage: ProjectStage,
  /** Who or what, when the stage is "waiting". */
  waitingOn: z.string().optional(),
  /** One line. Required when moving to "doing". */
  nextStep: z.string().optional(),
  ownerId: PersonId,
  helperIds: z.array(PersonId),
  dueOn: IsoDate.optional(),
  links: z.array(z.object({ label: z.string(), url: z.string() })),
  comments: z.array(z.object({ authorId: PersonId, at: IsoDateTime, body: z.string() })),
  /** Any edit, comment or move. Stale after 14 days without one. */
  changedAt: IsoDateTime,
  labels: z.array(ProjectLabel),
  visibility: ProjectVisibility,
  /** 0-based order in its stage's column, counting only the projects the reader sees. */
  position: z.number().int().min(0),
});

export type ProjectLabel = z.infer<typeof ProjectLabel>;
export type Project = z.infer<typeof Project>;

export const projectsProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/projects",
      summary:
        "The projects this staff member may open, with the staff who can own or help (issues 31 and 843)",
    })
    .errors({ FORBIDDEN: {} })
    .output(
      z.object({
        projects: z.array(Project),
        staff: z.array(Person),
        /** Stage changes, changes to who can see a project and deletions, newest first. */
        log: z.array(AuditEntry),
      }),
    ),
  /** Deletes a project; the deletion stays in the log. Owner or principal. */
  delete: api
    .route({ method: "DELETE", path: "/projects/{id}", summary: "Delete a project" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ id: z.string() }))
    .output(z.object({ ok: z.boolean() })),
  create: api
    .route({ method: "POST", path: "/projects", summary: "A new project, last in its stage" })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        title: z.string().trim().min(1).max(120),
        description: z.string().trim().max(1000).optional(),
        ownerId: PersonId,
        nextStep: z.string().trim().max(200).optional(),
        dueOn: z.string().optional(),
        labels: z.array(ProjectLabel).optional(),
        /** All staff when left out. */
        visibility: ProjectVisibility.optional(),
      }),
    )
    .output(Project),
  /** Edits the details. A null due date clears it. Owner, helpers or principal. */
  update: api
    .route({ method: "PATCH", path: "/projects/{id}", summary: "Edit a project" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        id: z.string(),
        title: z.string().trim().min(1).max(120).optional(),
        description: z.string().trim().max(1000).optional(),
        ownerId: PersonId.optional(),
        dueOn: z.string().nullable().optional(),
        labels: z.array(ProjectLabel).optional(),
        visibility: ProjectVisibility.optional(),
      }),
    )
    .output(Project),
  /**
   * Moves a project to a stage, at a position in its column (last when left out).
   * "doing" needs a next step and "waiting" needs who or what. Owner, helpers or principal.
   */
  move: api
    .route({ method: "POST", path: "/projects/{id}/move", summary: "Move a project" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      z.object({
        id: z.string(),
        stage: ProjectStage,
        position: z.number().int().min(0).optional(),
        nextStep: z.string().trim().max(200).optional(),
        waitingOn: z.string().trim().max(200).optional(),
      }),
    )
    .output(Project),
  comment: api
    .route({ method: "POST", path: "/projects/{id}/comments", summary: "Comment on a project" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ id: z.string(), body: z.string().trim().min(1).max(2000) }))
    .output(Project),
};
