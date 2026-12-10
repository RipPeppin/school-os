// Contract test: the fake implementation must return exactly what the contract promises.
// shortcut: runs in-process against the fake only; move into a shared suite over HTTP (OpenAPILink) when a real server exists.
import { describe, expect, it } from "vitest";
import { Person, Project } from "@school-os/contract";
import { DEMO, createFakeClient } from "./index.ts";

describe("projects (#31)", () => {
  const as = (id: string) => createFakeClient({ getViewerId: () => id });
  const order = (projects: Project[], stage: Project["stage"]) =>
    projects.filter((p) => p.stage === stage).map((p) => p.id);
  const expectConsistent = (projects: Project[]) => {
    for (const stage of new Set(projects.map((p) => p.stage))) {
      const positions = projects.filter((p) => p.stage === stage).map((p) => p.position);
      expect(positions).toEqual(positions.map((_, i) => i));
    }
  };

  it("is never visible to parents or students", async () => {
    await expect(as(DEMO.parent).projects.list()).rejects.toThrow(/forbidden/i);
    await expect(as(DEMO.studentHigh).projects.list()).rejects.toThrow(/forbidden/i);
    const { projects, staff } = await as(DEMO.billing).projects.list();
    expect(projects.length).toBeGreaterThan(0);
    for (const p of projects) Project.parse(p);
    for (const s of staff)
      expect(Person.parse(s).roles).toContainEqual(expect.stringMatching(/^(teacher|admin)$/));
    expectConsistent(projects);
  });

  it("lets owners and helpers move a project, and asks for what each stage needs", async () => {
    const teacher = as(DEMO.teacher);
    await expect(
      teacher.projects.move({ id: "project-science-fair", stage: "doing" }),
    ).rejects.toThrow(/next step/);
    const moved = await teacher.projects.move({
      id: "project-science-fair",
      stage: "doing",
      nextStep: "Book the gym",
    });
    expect(moved).toMatchObject({ stage: "doing", nextStep: "Book the gym" });
    // Not hers, and she isn't a helper: only a comment.
    await expect(
      teacher.projects.move({ id: "project-winter-concert", stage: "done" }),
    ).rejects.toThrow(/forbidden/i);
    const commented = await teacher.projects.comment({
      id: "project-winter-concert",
      body: "Happy to help.",
    });
    expect(commented.comments.at(-1)?.authorId).toBe(DEMO.teacher);
  });

  it("drops a project at a position and keeps every stage in order", async () => {
    const principal = as(DEMO.principal);
    const before = (await principal.projects.list()).projects;
    const ideas = order(before, "idea");
    const last = ideas.at(-1)!;
    await principal.projects.move({ id: last, stage: "idea", position: 0 });
    let after = (await principal.projects.list()).projects;
    expect(order(after, "idea")).toEqual([last, ...ideas.slice(0, -1)]);
    expectConsistent(after);

    const done = order(after, "done");
    await principal.projects.move({ id: last, stage: "done", position: 0 });
    after = (await principal.projects.list()).projects;
    expect(order(after, "done")).toEqual([last, ...done]);
    expect(order(after, "idea")).toEqual(ideas.slice(0, -1));
    expectConsistent(after);
  });

  it("adds and edits a project with labels and a due date", async () => {
    const teacher = as(DEMO.teacher);
    const created = await teacher.projects.create({
      title: "Book the bus",
      ownerId: DEMO.teacher,
      dueOn: "2026-12-20",
      labels: ["event"],
    });
    expect(created).toMatchObject({ stage: "idea", labels: ["event"] });
    const { projects } = await teacher.projects.list();
    expect(order(projects, "idea").at(-1)).toBe(created.id);
    const edited = await teacher.projects.update({
      id: created.id,
      title: "Book two buses",
      dueOn: null,
      labels: ["event", "urgent"],
    });
    expect(edited).toMatchObject({ title: "Book two buses", labels: ["event", "urgent"] });
    expect(edited.dueOn).toBeUndefined();
    await expect(teacher.projects.update({ id: created.id, ownerId: DEMO.parent })).rejects.toThrow(
      /owner must be staff/i,
    );
  });

  it("records stage changes and deletions; only the owner or principal deletes", async () => {
    let viewerId: string = DEMO.teacher;
    const client = createFakeClient({ getViewerId: () => viewerId });
    await client.projects.move({
      id: "project-science-fair",
      stage: "doing",
      nextStep: "Book the gym",
    });
    await expect(client.projects.delete({ id: "project-winter-concert" })).rejects.toThrow(
      /owner or the principal/,
    );
    await client.projects.delete({ id: "project-science-fair" });
    const { projects, log } = await client.projects.list();
    expect(projects.some((p) => p.id === "project-science-fair")).toBe(false);
    expectConsistent(projects);
    expect(log.map((e) => e.action)).toEqual(["project.deleted", "project.moved"]);
    expect(log[1]).toMatchObject({ actorId: DEMO.teacher, from: "idea", to: "doing" });

    viewerId = DEMO.principal;
    await client.projects.delete({ id: "project-winter-concert" });
  });
});
