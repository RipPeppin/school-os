import { createRouterClient } from "@orpc/server";
import { describe, expect, it } from "vitest";
import {
  DEMO,
  type Dataset,
  createFakeClient,
  createFakeRouter,
  generateDataset,
} from "./index.ts";
import type { ClassroomDecisions } from "@school-os/contract";
import { verifyWebhook } from "./webhooks.ts";

/** One fake school whose signed-in person can change mid-test. */
function school(first: string) {
  const viewer = { id: first };
  return { viewer, client: createFakeClient({ getViewerId: () => viewer.id }) };
}
const as = (id: string) => school(id).client;

describe("student import", () => {
  const csv = [
    "student_given_name,student_family_name,grade_level,guardian_given_name,guardian_family_name,guardian_email,guardian_phone",
    "Omar,Test,7,Rania,Test,rania@example.com,",
    "Huda,Test,3,Rania,Test,rania@example.com,",
    "Ali,Sample,K,Asma,Sample,,813-555-0199",
  ].join("\n");

  it("lists Classroom classes for the principal and teachers only", async () => {
    await expect(as(DEMO.parent).imports.classroomCourses()).rejects.toThrow("Forbidden");
    expect(await as(DEMO.teacher).imports.classroomCourses()).toMatchObject({ kind: "ok" });
  });

  it("is for the office and principal only", async () => {
    await expect(as(DEMO.teacher).imports.preview({ csv })).rejects.toThrow("Forbidden");
    await expect(as(DEMO.billing).imports.preview({ csv })).rejects.toThrow("Forbidden");
  });

  it("adds one family per shared contact and one guardian record per person", async () => {
    const office = as(DEMO.office);
    const preview = await office.imports.preview({ csv });
    expect(preview.families.map((f) => f.rowLines)).toEqual([[2, 3], [4]]);
    expect(preview.uncertain).toEqual([]);
    const report = await office.imports.commit({ csv, decisions: {} });
    expect(report).toMatchObject({ studentsAdded: 3, guardiansAdded: 2, familiesAdded: 2 });
  });

  it("previews what it will do, then a re-run with student_id updates instead of adding", async () => {
    const file = (grade: number) =>
      [
        "student_id,student_given_name,student_family_name,grade_level,guardian_given_name,guardian_family_name,guardian_email,guardian_phone",
        `T-1,Omar,Test,${grade},Rania,Test,rania.t@example.com,`,
        "T-2,,Test,3,,,,",
      ].join("\n");
    const office = as(DEMO.office);
    const preview = await office.imports.preview({ csv: file(7), decisions: {} });
    expect(preview.changes.map((c) => [c.record, c.action])).toEqual([
      ["family", "create"],
      ["student", "create"],
      ["guardian", "create"],
    ]);
    expect(preview.rowsSkipped).toEqual([{ line: 3, code: "noStudentName" }]);
    await office.imports.commit({ csv: file(7), decisions: {} });

    const again = await office.imports.preview({ csv: file(8), decisions: {} });
    expect(again.uncertain).toEqual([]);
    const report = await office.imports.commit({ csv: file(8), decisions: {} });
    expect(report).toMatchObject({ studentsAdded: 0, studentsUpdated: 1, familiesAdded: 0 });
    // Grade 8 is now stored: the same file once more changes nothing.
    const third = await office.imports.preview({ csv: file(8), decisions: {} });
    expect(third.changes.find((c) => c.record === "student")).toMatchObject({
      action: "skip",
      reason: "unchanged",
    });
  });
});

describe("staff, classes, enrolment and grades import", () => {
  const csv = (header: string, ...rows: string[]) => [header, ...rows].join("\n");
  const staff = csv(
    "staff_id,given_name,family_name,email,phone,title",
    "T-50,Layla,Mansour,layla.m@example.org,,",
  );
  const sections = csv(
    "section_id,course_name,subject,grade_level,room,days,starts_at,ends_at,teacher_email",
    "SCI6,Science 6,Science,6,21,Mon Wed Fri,09:00,09:50,layla.m@example.org",
  );
  const families = csv(
    "student_id,student_given_name,student_family_name,grade_level,guardian_given_name,guardian_family_name,guardian_email,guardian_phone",
    "ST-60,Rami,Haddad,6,Mona,Haddad,mona.h@example.org,",
  );
  const enrolment = csv("section_id,student_id,starts_on", "SCI6,ST-60,");
  const grades = csv(
    "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment",
    "SCI6,ST-60,lab1,Plant lab,Homework,20,2026-12-01,18,",
  );

  it("imports in order, re-runs without duplicates, and keeps grades for the principal", async () => {
    const { viewer, client: office } = school(DEMO.office);
    expect(await office.imports.commitRecords({ kind: "staff", csv: staff })).toMatchObject({
      created: 1,
    });
    // New staff come with no role, so they can't teach a class until the principal says so (issue 284).
    expect(
      (await office.imports.previewRecords({ kind: "sections", csv: sections })).rowsSkipped,
    ).toEqual([{ line: 2, code: "noTeacherRole", detail: "layla.m@example.org" }]);
    viewer.id = DEMO.principal;
    const layla = (await office.core.permissions()).staff.find(
      (p) => p.email === "layla.m@example.org",
    );
    expect(layla?.roles).toEqual([]);
    await office.core.setTeacher({ personId: layla!.id, teacher: true });
    viewer.id = DEMO.office;
    expect(await office.imports.commitRecords({ kind: "sections", csv: sections })).toMatchObject({
      created: 1,
    });
    await office.imports.commit({ csv: families, decisions: {} });
    expect(await office.imports.commitRecords({ kind: "enrolment", csv: enrolment })).toMatchObject(
      { created: 1 },
    );

    // A new class has no categories yet: the row waits until the teacher adds Homework.
    await expect(office.imports.previewRecords({ kind: "grades", csv: grades })).rejects.toThrow(
      "Forbidden",
    );
    viewer.id = DEMO.principal;
    expect(
      (await office.imports.previewRecords({ kind: "grades", csv: grades })).rowsSkipped,
    ).toEqual([{ line: 2, code: "noCategory", detail: "Homework" }]);

    // The same files again change nothing.
    for (const [kind, file] of [
      ["staff", staff],
      ["sections", sections],
      ["enrolment", enrolment],
    ] as const)
      expect(await office.imports.commitRecords({ kind, csv: file })).toMatchObject({
        created: 0,
        updated: 0,
      });
  });
});

describe("Google Classroom import", () => {
  it("lets a teacher import their own class only; the office never; the principal any", async () => {
    const { viewer, client } = school(DEMO.teacher);
    const courses = await client.imports.classroomCourses();
    if (courses.kind !== "ok") throw new Error(courses.kind);
    const course = courses.courses[0]!;
    const sectionId = course.id.replace(/^gc-/, "");
    const input = { courseId: course.id, sectionId };

    const first = await client.imports.previewClassroom(input);
    if (first.kind !== "ok") throw new Error(first.kind);
    // The made-up new student and the "Classroom projects" category wait for a decision.
    expect(first.preview.unmatchedStudents.map((s) => s.name)).toEqual(["Zayd Rahman"]);
    expect(first.preview.createsPeople).toBe(false);
    expect(first.preview.unmatchedCategories.map((c) => c.name)).toEqual(["Classroom projects"]);
    await expect(client.imports.commitClassroom(input)).rejects.toThrow("decision");

    const decisions: ClassroomDecisions = [
      { kind: "student", userId: `gu-new-${sectionId}`, choice: "create" },
      { kind: "skipCategory", categoryId: "gk-projects" },
    ];
    // Only the office or a principal creates people (issue 284): the teacher's run leaves Zayd for the office.
    const done = await client.imports.commitClassroom({ ...input, decisions });
    if (done.kind !== "ok") throw new Error(done.kind);
    const after = await client.imports.previewClassroom({ ...input, decisions });
    if (after.kind !== "ok") throw new Error(after.kind);
    expect(after.preview.changes.filter((c) => c.action !== "skip")).toEqual([]);
    expect(after.preview.changes).toContainEqual(
      expect.objectContaining({ record: "student", name: "Zayd Rahman", reason: "askOffice" }),
    );
    viewer.id = DEMO.principal;
    const added = await client.imports.commitClassroom({ ...input, decisions });
    if (added.kind !== "ok") throw new Error(added.kind);
    expect(added.report.created).toBeGreaterThan(1);
    expect(done.report.created).toBeGreaterThan(3);
    expect(done.report.rowsSkipped.map((r) => r.code).sort()).toEqual([
      "categorySkipped",
      "ungraded",
    ]);

    // A re-run finds the student the principal added and the work brought in.
    const again = await client.imports.previewClassroom({ ...input, decisions });
    if (again.kind !== "ok") throw new Error(again.kind);
    expect(again.preview.undecided).toBe(0);
    expect(again.preview.changes.filter((c) => c.action !== "skip")).toEqual([]);

    viewer.id = DEMO.teacher;
    const other = generateDataset().sections.find((s) => !s.teacherIds.includes(DEMO.teacher))!;
    await expect(
      client.imports.previewClassroom({ courseId: `gc-${other.id}`, sectionId: other.id }),
    ).rejects.toThrow("Forbidden");
    viewer.id = DEMO.office;
    await expect(client.imports.previewClassroom(input)).rejects.toThrow("Forbidden");
    viewer.id = DEMO.principal;
    expect((await client.imports.previewClassroom(input)).kind).toBe("ok");
  });
});

describe("import safety (#22)", () => {
  const client = (db: Dataset, viewerId: string) =>
    createRouterClient(createFakeRouter(db), { context: { viewerId } });

  it("re-runs without adding a guardian who has no email or phone again", async () => {
    const db = generateDataset();
    const office = client(db, DEMO.office);
    const csv = [
      "student_id,student_given_name,student_family_name,grade_level,guardian_given_name,guardian_family_name,guardian_email,guardian_phone",
      "SQ-1,Ziyad,Qasim,5,Hamza,Qasim,,",
    ].join("\n");
    expect(await office.imports.commit({ csv, decisions: {} })).toMatchObject({
      guardiansAdded: 1,
    });
    expect(await office.imports.commit({ csv, decisions: {} })).toMatchObject({
      studentsAdded: 0,
      guardiansAdded: 0,
    });
  });

  it("flags someone edited in school-os since their last import, until the next import", async () => {
    const db = generateDataset();
    const office = client(db, DEMO.office);
    const staff = (title: string) =>
      `staff_id,given_name,family_name,email,phone,title\nT-85,Bilal,حداد,bilal.h@example.org,,${title}`;
    await office.imports.commitRecords({ kind: "staff", csv: staff("Teacher") });
    const flagOf = async (title: string) =>
      (await office.imports.previewRecords({ kind: "staff", csv: staff(title) })).changes[0]?.flag;
    expect(await flagOf("Head of maths")).toBeUndefined();

    const bilal = db.people.find((p) => p.email === "bilal.h@example.org")!;
    // A language change is not an edit of anything the import writes.
    await client(db, bilal.id).core.setLanguage({ language: "ar" });
    expect(await flagOf("Head of maths")).toBeUndefined();
    // No screen edits a person's imported fields yet; one that does marks them edited, as here.
    db.importEdits[bilal.id] = "edited";
    expect(await flagOf("Head of maths")).toBe("editedSinceImport");

    await office.imports.commitRecords({ kind: "staff", csv: staff("Head of maths") });
    expect(await flagOf("Head of science")).toBeUndefined();
  });

  it("imports a closed grading period's grades read-only, and grading refuses to change them", async () => {
    const db = generateDataset();
    const category = db.categories[0]!;
    const section = db.sections.find((x) => x.id === category.sectionId)!;
    const studentId = section.studentIds[0]!;
    db.importRefs.push(
      { kind: "person", source: "csv", sourceId: "ST-90", recordId: studentId },
      { kind: "section", source: "csv", sourceId: "SEC-90", recordId: section.id },
    );
    // Quarter 1 ended on 2026-10-23.
    const grades = [
      "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment",
      `SEC-90,ST-90,q1-hw,Quarter 1 homework,${category.name},10,2026-10-01,7,`,
    ].join("\n");
    const principal = client(db, DEMO.principal);
    const preview = await principal.imports.previewRecords({ kind: "grades", csv: grades });
    expect(preview.changes.find((c) => c.record === "result")?.flag).toBe("readOnly");
    await principal.imports.commitRecords({ kind: "grades", csv: grades });

    const item = db.lineItems.find((li) => li.title === "Quarter 1 homework")!;
    await expect(
      principal.gradebook.setResult({ lineItemId: item.id, studentId, score: 10 }),
    ).rejects.toThrow("closed");
    await expect(
      principal.assignments.grade({ assignmentId: item.id, studentId, score: 10 }),
    ).rejects.toThrow("closed");
    expect(db.results.find((r) => r.lineItemId === item.id)).toMatchObject({
      score: 7,
      readOnly: true,
    });

    // A re-run with a new score is left out, and its points possible can't change by hand either.
    const again = await principal.imports.commitRecords({
      kind: "grades",
      csv: grades.replace(",10,2026-10-01,7,", ",20,2026-10-01,3,"),
    });
    expect(again.rowsSkipped).toMatchObject([{ line: 2, code: "readOnly" }]);
    const save = (dueAt: string, pointsPossible: number, id: string | null = item.id) =>
      principal.assignments.save({
        ...(id ? { id } : {}),
        sectionId: item.sectionId,
        categoryId: item.categoryId,
        title: item.title,
        kind: item.kind,
        description: "",
        dueAt,
        pointsPossible,
        submission: "none",
        attachments: [],
        assignedAt: null,
      });
    await expect(save(item.dueAt, 20)).rejects.toThrow("closed");
    // Moving the due date into an open period first can't unlock them.
    await expect(save("2026-11-02T08:00:00", 10)).rejects.toThrow("closed");
    expect(item).toMatchObject({ pointsPossible: 10, gradingPeriodId: "q1" });
    // Nor can an open period's line item change its points on its way into a closed one.
    const open = await save("2026-11-02T08:00:00", 10, null);
    await expect(save("2026-10-01T08:00:00", 20, open.lineItem.id)).rejects.toThrow("closed");
    expect(db.results.find((r) => r.lineItemId === item.id)?.score).toBe(7);
  });

  it("keeps a closed period's points when a quiz or rubric would change them (PR 292)", async () => {
    const db = generateDataset();
    const category = db.categories[0]!;
    const principal = client(db, DEMO.principal);
    // Quarter 1 ended on 2026-10-23.
    const work = (submission: "quiz" | "none") =>
      principal.assignments.save({
        sectionId: category.sectionId,
        categoryId: category.id,
        title: "Quarter 1 check",
        kind: "quiz",
        description: "",
        dueAt: "2026-10-01T08:00:00",
        pointsPossible: 5,
        submission,
        attachments: [],
        assignedAt: null,
      });
    const quiz = (await work("quiz")).lineItem;
    const question = {
      kind: "trueFalse" as const,
      id: "q1",
      prompt: "True?",
      points: 1,
      correct: true,
    };
    await expect(
      principal.quizzes.save({ assignmentId: quiz.id, questions: [question], attempts: 1 }),
    ).rejects.toThrow("closed");
    const marked = (await work("none")).lineItem;
    const levels = [
      { title: "All", points: 8 },
      { title: "None", points: 0 },
    ];
    await expect(
      principal.rubrics.save({
        assignmentId: marked.id,
        criteria: [{ title: "Accuracy", levels }],
      }),
    ).rejects.toThrow("closed");
    expect(db.lineItems.filter((li) => [quiz.id, marked.id].includes(li.id))).toMatchObject([
      { pointsPossible: 5 },
      { pointsPossible: 5 },
    ]);
  });
});

describe("emergency alerts", () => {
  it("only the principal can send them", async () => {
    const send = { template: "closure" as const, message: "School is closed today.", test: false };
    await expect(as(DEMO.office).alerts.send(send)).rejects.toThrow("Forbidden");
    await expect(as(DEMO.teacher).alerts.audience()).rejects.toThrow("Forbidden");
  });

  it("reports delivery and lists families not reached", async () => {
    const principal = as(DEMO.principal);
    const audience = await principal.alerts.audience();
    const test = await principal.alerts.send({ template: "closure", message: "Test", test: true });
    expect(test.report.sent).toBe(1);
    expect(await principal.alerts.latest()).toBeNull();

    const alert = await principal.alerts.send({
      template: "weather",
      message: "Closed for the storm.",
      test: false,
    });
    const r = alert.report;
    expect(r.sent + r.optedOut).toBe(audience.phones);
    expect(r.delivered + r.failed).toBe(r.sent);
    expect(r.notReached.filter((f) => f.reason === "noMobile")).toHaveLength(audience.noMobile);
    expect((await principal.alerts.latest())?.id).toBe(alert.id);
  });

  it("posts a real alert as an urgent announcement families see", async () => {
    const { viewer, client } = school(DEMO.principal);
    await client.alerts.send({
      template: "weather",
      message: "Closed for the storm.",
      test: false,
    });
    viewer.id = DEMO.parent;
    const [first] = await client.announcements.list({});
    expect(first).toMatchObject({ urgent: true, body: "Closed for the storm." });
  });
});

describe("OneRoster export", () => {
  it("is for the principal only", async () => {
    const opts = { email: true, parents: false };
    await expect(as(DEMO.office).exports.oneRoster(opts)).rejects.toThrow("Forbidden");
    const files = await as(DEMO.principal).exports.oneRoster(opts);
    expect(Object.keys(files)).toContain("users.csv");
    // Every class is in the export, one row each after the header.
    expect(files["classes.csv"]?.trim().split("\n").length).toBeGreaterThan(1);
  });
});

describe("full export", () => {
  it("leaves out private messages, alerts and webhook secrets", async () => {
    const files = Object.keys(await as(DEMO.principal).exports.full());
    expect(files).toContain("people.json");
    for (const left of ["threads", "alerts", "webhookEndpoints", "webhookDeliveries"])
      expect(files).not.toContain(`${left}.json`);
  });

  const withDb = () => {
    const db = generateDataset();
    return {
      db,
      client: createRouterClient(createFakeRouter(db), { context: { viewerId: DEMO.principal } }),
    };
  };

  it("leaves out the reasons for opening threads unless messages are included", async () => {
    const { db, client } = withDb();
    await client.messaging.oversee({
      threadId: db.threads[0]!.id,
      reason: "Quoting: secret words",
    });
    const files = await client.exports.full();
    expect(files["auditLog.json"]).not.toContain("secret words");
    expect(files["auditLog.json"]).not.toContain("thread.opened");
  });

  it("leaves out an earlier export's reason unless messages are included", async () => {
    const { client } = withDb();
    await client.exports.full({ messagesReason: "Inquiry about a named pupil" });
    const files = await client.exports.full();
    expect(files["auditLog.json"]).toContain("records.exported");
    expect(files["auditLog.json"]).not.toContain("Inquiry about a named pupil");
  });

  it("includes private messages only with a written reason, and logs the reason", async () => {
    const { db, client } = withDb();
    await expect(client.exports.full({ messagesReason: " " })).rejects.toThrow(
      "Input validation failed",
    );
    await client.messaging.oversee({ threadId: db.threads[0]!.id, reason: "A safeguarding check" });
    const files = await client.exports.full({ messagesReason: "Court order 42" });
    expect(Object.keys(files)).toContain("threads.json");
    expect(Object.keys(files)).not.toContain("alerts.json");
    expect(files["auditLog.json"]).toContain("A safeguarding check");
    expect(db.auditLog.at(-1)).toMatchObject({
      actorId: DEMO.principal,
      action: "records.exported",
      format: "full",
      includes: ["email", "parents", "messages"],
      reason: "Court order 42",
    });
  });
});

describe("granting permissions (#26)", () => {
  it("is for the principal only, logs each change, and keeps one principal", async () => {
    const { viewer, client } = school(DEMO.office);
    await expect(
      client.core.setPermissions({ personId: DEMO.office, permissions: ["office", "principal"] }),
    ).rejects.toThrow("Forbidden");
    await expect(client.core.permissions()).rejects.toThrow("Forbidden");

    viewer.id = DEMO.principal;
    const office = await client.core.setPermissions({
      personId: DEMO.office,
      permissions: ["office", "billing"],
    });
    expect(office.permissions).toEqual(["billing", "office"]);
    const [entry] = (await client.core.permissions()).log;
    expect(entry).toMatchObject({
      actorId: DEMO.principal,
      subjectId: DEMO.office,
      before: ["office"],
      after: ["billing", "office"],
    });

    await expect(
      client.core.setPermissions({ personId: DEMO.principal, permissions: ["office"] }),
    ).rejects.toThrow("at least one principal");
    expect((await client.core.permissions()).log).toHaveLength(1);

    // Takes effect on the next request: the office person now has billing too.
    viewer.id = DEMO.office;
    expect((await client.core.me()).person.permissions).toEqual(["billing", "office"]);
  });
});

describe("staff with no role yet (issue 284)", () => {
  it("see who they are and nothing else", async () => {
    const client = as(DEMO.newStaff);
    expect((await client.core.me()).person.roles).toEqual([]);
    expect(await client.core.setLanguage({ language: "ar" })).toEqual({ ok: true });
    // View as's list needs no session on the server, so a role doesn't matter for it either.
    expect((await client.core.viewers()).length).toBeGreaterThan(0);
    await expect(client.core.sections({})).rejects.toThrow("Forbidden");
    await expect(client.core.inbox()).rejects.toThrow("Forbidden");
    await expect(client.core.teachers()).rejects.toThrow("Forbidden");
    await expect(client.feedback.send({ page: "/", note: "x" })).rejects.toThrow("Forbidden");
  });

  it("get the teacher role from the principal only, and each change is logged", async () => {
    const { viewer, client } = school(DEMO.office);
    const give = (teacher: boolean) => client.core.setTeacher({ personId: DEMO.newStaff, teacher });
    await expect(give(true)).rejects.toThrow("Forbidden");

    viewer.id = DEMO.principal;
    const { staff } = await client.core.permissions();
    expect(staff.map((p) => p.id)).toContain(DEMO.newStaff);
    expect(staff.map((p) => p.id)).not.toContain(DEMO.principal);
    expect((await give(true)).roles).toEqual(["teacher"]);
    expect((await give(false)).roles).toEqual([]);
    const log = (await client.core.permissions()).log.slice(0, 2);
    expect(log).toMatchObject([
      { action: "role.removed", subjectId: DEMO.newStaff, role: "teacher" },
      { action: "role.granted", subjectId: DEMO.newStaff, role: "teacher" },
    ]);
    // Not for students, parents or office staff.
    await expect(client.core.setTeacher({ personId: DEMO.parent, teacher: true })).rejects.toThrow(
      "Not Found",
    );
  });
});

describe("webhooks (#34)", () => {
  it("is for the principal; blocks private addresses; signs, tests, pauses and resends", async () => {
    const { viewer, client } = school(DEMO.office);
    const hook = { url: "https://hooks.example.org/school", events: ["alert.sent" as const] };
    await expect(client.webhooks.create(hook)).rejects.toThrow("Forbidden");

    viewer.id = DEMO.principal;
    await expect(
      client.webhooks.create({ ...hook, url: "http://192.168.1.5/hook" }),
    ).rejects.toThrow("school's own network");
    const { endpoint, secret } = await client.webhooks.create(hook);
    expect(secret).toMatch(/^whsec_/);
    expect(endpoint.secretEnd).toBe(secret.slice(-4));

    const test = await client.webhooks.test({ id: endpoint.id });
    expect(test).toMatchObject({ test: true, status: "delivered", responseCode: 200 });
    expect(
      await verifyWebhook(
        secret,
        {
          "webhook-id": test.headers["webhook-id"] ?? "",
          "webhook-timestamp": test.headers["webhook-timestamp"] ?? "",
          "webhook-signature": test.headers["webhook-signature"] ?? "",
        },
        test.body,
        Number(test.headers["webhook-timestamp"]),
      ),
    ).toBe(true);

    // A real alert reaches the subscribed endpoint; a paused one gets nothing.
    await client.alerts.send({ template: "closure", message: "Closed today.", test: false });
    await client.webhooks.setPaused({ id: endpoint.id, paused: true });
    await client.alerts.send({ template: "allClear", message: "All clear.", test: false });
    const { deliveries } = await client.webhooks.list();
    expect(deliveries.map((d) => d.event)).toEqual(["alert.sent", "alert.sent"]);
    expect(JSON.parse(deliveries[0]!.body).data.template).toBe("closure");

    const again = await client.webhooks.resend({ deliveryId: deliveries[0]!.id });
    expect(again.id).not.toBe(deliveries[0]!.id);
    await client.webhooks.delete({ id: endpoint.id });
    expect((await client.webhooks.list()).endpoints).toHaveLength(0);
  });
});
