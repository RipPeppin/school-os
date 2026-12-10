import { ORPCError } from "@orpc/server";
import { applyMove, isPrincipal, type Project } from "@school-os/contract";
import { type FakeContext, type Helpers } from "./helpers.ts";

export function projectsHandlers(h: Helpers) {
  const { db, os, viewer, isStaff, stamp } = h;
  /** Projects are staff work: parents and students never reach them (#31). */
  const staffOnly = (context: FakeContext) => {
    const person = viewer(context);
    if (!isStaff(person)) throw new ORPCError("FORBIDDEN");
    return person;
  };
  const staffMember = (id: string) => {
    const person = db.people.find((p) => p.id === id);
    if (!person || !isStaff(person))
      throw new ORPCError("BAD_REQUEST", { message: "The owner must be staff." });
    return person;
  };
  const editableProject = (context: FakeContext, id: string) => {
    const actor = staffOnly(context);
    const project = db.projects.find((p) => p.id === id);
    if (!project) throw new ORPCError("NOT_FOUND");
    const involved = project.ownerId === actor.id || project.helperIds.includes(actor.id);
    if (!involved && !isPrincipal(actor)) throw new ORPCError("FORBIDDEN");
    return project;
  };
  return {
    list: os.projects.list.handler(({ context }) => {
      staffOnly(context);
      return {
        projects: [...db.projects].sort(
          (a, b) => a.stage.localeCompare(b.stage) || a.position - b.position,
        ),
        staff: db.people.filter(isStaff),
        log: db.auditLog.filter((e) => e.action.startsWith("project.")).reverse(),
      };
    }),
    delete: os.projects.delete.handler(({ context, input }) => {
      const actor = staffOnly(context);
      const project = db.projects.find((p) => p.id === input.id);
      if (!project) throw new ORPCError("NOT_FOUND");
      if (project.ownerId !== actor.id && !isPrincipal(actor))
        throw new ORPCError("FORBIDDEN", {
          message: "Only the owner or the principal can delete a project.",
        });
      db.projects = applyMove(db.projects, project.id, project.stage, Infinity).filter(
        (p) => p.id !== project.id,
      );
      db.auditLog.push({
        id: `audit-${db.auditLog.length + 1}`,
        schoolId: db.school.id,
        at: stamp(),
        actorId: actor.id,
        subjectId: project.id,
        action: "project.deleted",
        title: project.title,
      });
      return { ok: true };
    }),
    create: os.projects.create.handler(({ context, input }) => {
      staffOnly(context);
      const owner = staffMember(input.ownerId);
      const stage = input.nextStep ? ("doing" as const) : ("idea" as const);
      const project: Project = {
        id: `project-${db.projects.length + 1}-${Date.now().toString(36)}`,
        schoolId: db.school.id,
        title: input.title,
        description: input.description || undefined,
        stage,
        nextStep: input.nextStep || undefined,
        ownerId: owner.id,
        helperIds: [],
        dueOn: input.dueOn || undefined,
        links: [],
        comments: [],
        changedAt: stamp(),
        labels: input.labels ?? [],
        position: db.projects.filter((p) => p.stage === stage).length,
      };
      db.projects.push(project);
      return project;
    }),
    update: os.projects.update.handler(({ context, input }) => {
      const project = editableProject(context, input.id);
      const { id: _, dueOn, ownerId, ...fields } = input;
      Object.assign(project, fields, {
        ...(ownerId && { ownerId: staffMember(ownerId).id }),
        ...(dueOn !== undefined && { dueOn: dueOn || undefined }),
        ...(fields.description !== undefined && { description: fields.description || undefined }),
        changedAt: stamp(),
      });
      return project;
    }),
    move: os.projects.move.handler(({ context, input }) => {
      const project = editableProject(context, input.id);
      const nextStep = input.nextStep || project.nextStep;
      const waitingOn = input.waitingOn || project.waitingOn;
      if (input.stage === "doing" && !nextStep)
        throw new ORPCError("BAD_REQUEST", { message: "Add the next step." });
      if (input.stage === "waiting" && !waitingOn)
        throw new ORPCError("BAD_REQUEST", { message: "Say who or what you're waiting on." });
      if (project.stage !== input.stage)
        db.auditLog.push({
          id: `audit-${db.auditLog.length + 1}`,
          schoolId: db.school.id,
          at: stamp(),
          actorId: viewer(context).id,
          subjectId: project.id,
          action: "project.moved",
          title: project.title,
          from: project.stage,
          to: input.stage,
        });
      db.projects = applyMove(db.projects, project.id, input.stage, input.position ?? Infinity);
      const moved = db.projects.find((p) => p.id === project.id)!;
      Object.assign(moved, {
        nextStep,
        waitingOn: input.stage === "waiting" ? waitingOn : undefined,
        changedAt: stamp(),
      });
      return moved;
    }),
    comment: os.projects.comment.handler(({ context, input }) => {
      const actor = staffOnly(context);
      const project = db.projects.find((p) => p.id === input.id);
      if (!project) throw new ORPCError("NOT_FOUND");
      // Any staff member can comment; editing stays with the owner and helpers.
      project.comments.push({ authorId: actor.id, at: stamp(), body: input.body });
      project.changedAt = stamp();
      return project;
    }),
  };
}
