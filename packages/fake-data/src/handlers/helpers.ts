import { implement, ORPCError } from "@orpc/server";
import {
  type Assignment,
  type Audience,
  dueAtFor,
  contract,
  hasRole,
  isOffice,
  isPrincipal,
  type LineItem,
  type Person as NewPerson,
  PersonId,
  type Result,
  type Section,
  type WebhookEndpoint,
  type WebhookEventType,
  type WorkAttachment,
} from "@school-os/contract";
import { type Dataset } from "../generate.ts";
import { webhookHeaders } from "../webhooks.ts";

export type FakeContext = { viewerId: string };

// shortcut: delivery outcomes are made up from each guardian's id; the SMS adapter reports real ones (#23).
const outcome = (id: string) => {
  const h = Array.from(id).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7);
  return h % 41 === 0 ? "optedOut" : h % 53 === 0 ? "failed" : "delivered";
};

/** Rules and helpers the admin screens share: who may act, alerts' reach, and webhook delivery. */
function adminArea(db: Dataset) {
  // Who may see what (ADR 0007, #26). Principal can do everything; the real server enforces the same rules.
  const allow = (ok: boolean, person: NewPerson) => {
    if (!ok) throw new ORPCError("FORBIDDEN");
    return person;
  };
  const stamp = () => `${db.today}T${new Date().toTimeString().slice(0, 8)}`;
  // Secrets stay out of the dataset, as they would stay out of API responses.
  const secrets = new Map<string, string>();

  /**
   * Signs and "sends" one event to an endpoint and logs the delivery (#34).
   * shortcut: nothing leaves the browser; any URL containing "fail" fails. The real sender
   * posts from an outbox and retries with nextRetry() in webhooks.ts.
   */
  async function deliver(
    endpoint: WebhookEndpoint,
    event: WebhookEventType,
    data: Record<string, string>,
    test: boolean,
  ) {
    const at = stamp();
    const body = JSON.stringify({ type: event, timestamp: at, data });
    const id = `msg_${db.webhookDeliveries.length + 1}_${Date.now().toString(36)}`;
    const headers = await webhookHeaders(
      [secrets.get(endpoint.id) ?? ""],
      id,
      Math.floor(Date.now() / 1000),
      body,
    );
    const failed = endpoint.url.includes("fail");
    const delivery = {
      id,
      schoolId: db.school.id,
      endpointId: endpoint.id,
      event,
      at,
      test,
      status: failed ? ("failed" as const) : ("delivered" as const),
      responseCode: failed ? 500 : 200,
      headers,
      body,
    };
    db.webhookDeliveries.push(delivery);
    return delivery;
  }

  return {
    principalOnly: (person: NewPerson) => allow(isPrincipal(person), person),
    officeOrPrincipal: (person: NewPerson) => allow(isOffice(person), person),
    stamp,
    secrets,
    deliver,
    endpoint(id: string) {
      const endpoint = db.webhookEndpoints.find((e) => e.id === id);
      if (!endpoint) throw new ORPCError("NOT_FOUND");
      return endpoint;
    },
    /** Sends an event to every unpaused endpoint subscribed to it. */
    async emit(event: WebhookEventType, data: Record<string, string>) {
      for (const endpoint of db.webhookEndpoints)
        if (!endpoint.paused && endpoint.events.includes(event))
          await deliver(endpoint, event, data, false);
    },
    /** Every family and the mobile phones an alert would go to. */
    alertReach: () =>
      db.families.map((f) => ({
        id: f.id,
        name: f.name,
        phones: f.guardianIds
          .filter((id) => db.guardianships.some((g) => g.guardianId === id && g.receivesNotices))
          .map((id) => db.people.find((p) => p.id === id))
          .filter((g) => g?.phone)
          .map((g) => ({ outcome: outcome(g!.id) })),
      })),
  };
}

/** State and access rules more than one module's handlers share. Module-only helpers live in that module's file. */
export function createHelpers(db: Dataset) {
  const os = implement(contract).$context<FakeContext>();
  const viewer = ({ viewerId }: FakeContext) => {
    const person = db.people.find((p) => p.id === viewerId);
    if (!person) throw new ORPCError("UNAUTHORIZED");
    return person;
  };
  const guardianshipsOf = (guardianId: PersonId) =>
    db.guardianships.filter((g) => g.guardianId === guardianId);
  const childrenOf = (guardianId: PersonId) => {
    const ids = new Set(guardianshipsOf(guardianId).map((g) => g.studentId));
    return db.people.filter((p) => ids.has(p.id));
  };
  const admin = adminArea(db);
  const isStaff = (p: NewPerson) => hasRole(p, "teacher") || hasRole(p, "admin");
  // The school's fixed "today" with the real clock time, so new changes sort after the seeded ones.
  const stamp = () => `${db.today}T${new Date().toTimeString().slice(0, 8)}`;
  const personById = (id: string) => db.people.find((p) => p.id === id)!;
  const teachesSection = (section: Section, personId: PersonId) =>
    section.teacherIds.includes(personId);
  /**
   * Can this viewer see this student's classes and attendance, or with "grades" their grades and
   * work? Billing can't (#26); a guardian without seesGrades can't read grades.
   */
  const assertCanSeeStudent = (context: FakeContext, studentId: PersonId, what?: "grades") => {
    const viewing = viewer(context);
    const ok =
      (hasRole(viewing, "student") && viewing.id === studentId) ||
      (hasRole(viewing, "parent") &&
        guardianshipsOf(viewing.id).some(
          (g) => g.studentId === studentId && (what !== "grades" || g.seesGrades),
        )) ||
      (hasRole(viewing, "teacher") &&
        db.sections.some(
          (s) => teachesSection(s, viewing.id) && s.studentIds.includes(studentId),
        )) ||
      isOffice(viewing);
    if (!ok) throw new ORPCError("FORBIDDEN");
    return viewing;
  };
  /**
   * How the viewer sees a student's grades and work (docs/privacy.md): the student and their
   * guardians with seesGrades see every class, posted scores only, even a guardian who also teaches
   * (issue 119); Principal and Office every class with held scores; a teacher only the classes they
   * teach (issue 121: cover teachers see no work).
   */
  const studentWork = (context: FakeContext, studentId: PersonId) => {
    const viewing = viewer(context);
    const own = db.sections.filter((s) => s.studentIds.includes(studentId));
    const guardian = hasRole(viewing, "parent")
      ? guardianshipsOf(viewing.id).find((g) => g.studentId === studentId)
      : undefined;
    if ((hasRole(viewing, "student") && viewing.id === studentId) || guardian?.seesGrades)
      return { viewing, seesHeld: false, sections: own };
    if (!guardian && isOffice(viewing)) return { viewing, seesHeld: true, sections: own };
    const taught =
      !guardian && hasRole(viewing, "teacher")
        ? own.filter((s) => teachesSection(s, viewing.id))
        : [];
    if (!taught.length) throw new ORPCError("FORBIDDEN");
    return { viewing, seesHeld: true, sections: taught };
  };
  const within = (from: string, to: string | null) => from <= db.today && (!to || db.today <= to);
  /** A substitute covering this class today (issue 121). */
  const coversSection = (section: Section, personId: string) =>
    db.coverGrants.some(
      (g) => g.sectionId === section.id && g.teacherId === personId && within(g.startsOn, g.endsOn),
    );
  /** Students enrolled today: the register. Past students stay in `studentIds` for their results. */
  const onRegister = (section: Section) =>
    section.studentIds.filter((studentId) => {
      const e = db.enrolments.find((x) => x.sectionId === section.id && x.studentId === studentId);
      return !e || within(e.startsOn, e.endsOn);
    });
  /**
   * A class the viewer teaches, or any class for the principal; the office may read but not grade (#26).
   * A cover teacher reaches only the roster and register, and only during the cover (issue 121).
   */
  const sectionFor = (
    context: FakeContext,
    sectionId: string,
    action: "read" | "grade" | "register" = "read",
  ) => {
    const viewing = viewer(context);
    const section = db.sections.find((s) => s.id === sectionId);
    if (!section) throw new ORPCError("NOT_FOUND");
    const allowed =
      action === "grade"
        ? isPrincipal(viewing)
        : isOffice(viewing) || (action === "register" && coversSection(section, viewing.id));
    if (!teachesSection(section, viewing.id) && !allowed) throw new ORPCError("FORBIDDEN");
    return section;
  };
  /** Staff who are also parents never use staff powers on their own child's record (docs/privacy.md, issue 119). */
  const assertNotOwnChild = (context: FakeContext, studentId: string) => {
    if (childrenOf(viewer(context).id).some((c) => c.id === studentId))
      throw new ORPCError("FORBIDDEN");
  };
  /** Categories, work and results of one class; only one grading period's work if given. */
  const bookOf = (section: Section, gradingPeriodId?: string) => {
    const categories = db.categories.filter((c) => c.sectionId === section.id);
    const lineItems = db.lineItems
      .filter(
        (li) =>
          li.sectionId === section.id &&
          (!gradingPeriodId || li.gradingPeriodId === gradingPeriodId),
      )
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id.localeCompare(b.id));
    const itemIds = new Set(lineItems.map((li) => li.id));
    const results = db.results.filter((r) => itemIds.has(r.lineItemId));
    return { categories, lineItems, results };
  };
  // Assignment details beyond the line item (issue 128). Seeded work is handed in online and posted.
  const assignmentMeta = new Map<
    string,
    { attachments: WorkAttachment[]; submission: Assignment["submission"]; posted: boolean }
  >();
  const submissions = db.submissions;
  for (const q of db.quizzes)
    assignmentMeta.set(q.assignmentId, { attachments: [], submission: "quiz", posted: true });
  // A graded discussion is handed in by replying to it (issue 196).
  for (const d of db.discussions)
    if (d.assignmentId)
      assignmentMeta.set(d.assignmentId, {
        attachments: [],
        submission: "discussion",
        posted: true,
      });
  /** The grading period work due then falls in, or the last one. */
  const periodForDue = (dueAt: string) => {
    const due = dueAt.slice(0, 10);
    const periods = db.school.gradingPeriods;
    return (periods.find((p) => p.startsOn <= due && due <= p.endsOn) ?? periods.at(-1)!).id;
  };
  const assignmentOf = (lineItem: LineItem): Assignment => ({
    lineItem,
    ...(assignmentMeta.get(lineItem.id) ?? { attachments: [], submission: "online", posted: true }),
  });
  /** The work as one student sees it: due on their own date (issue 197). */
  const seenBy = (lineItem: LineItem, studentId: string): LineItem => ({
    ...lineItem,
    dueAt: dueAtFor(lineItem, studentId, db.dueDates),
  });
  const lineItemFor = (id: string) => {
    const item = db.lineItems.find((li) => li.id === id);
    if (!item) throw new ORPCError("NOT_FOUND");
    return item;
  };
  const resultOf = (lineItemId: string, studentId: PersonId) =>
    db.results.find((r) => r.lineItemId === lineItemId && r.studentId === studentId) ?? null;
  const resultFor = (lineItemId: string, studentId: PersonId) => {
    let result = resultOf(lineItemId, studentId);
    if (!result) {
      result = {
        id: `${lineItemId}-${studentId}`,
        schoolId: db.school.id,
        lineItemId,
        studentId,
        status: "notSubmitted",
        score: null,
        submittedAt: null,
        gradedAt: null,
      } satisfies Result;
      db.results.push(result);
    }
    return result;
  };
  /** Students and sections an announcement or event can reach for this viewer. */
  const reach = (context: FakeContext, studentId?: PersonId) => {
    const viewing = viewer(context);
    if (studentId) assertCanSeeStudent(context, studentId);
    const students = studentId
      ? [personById(studentId)]
      : hasRole(viewing, "parent")
        ? childrenOf(viewing.id)
        : hasRole(viewing, "student")
          ? [viewing]
          : [];
    const sectionIds = new Set(
      db.sections
        .filter(
          (s) =>
            teachesSection(s, viewing.id) || students.some((st) => s.studentIds.includes(st.id)),
        )
        .map((s) => s.id),
    );
    // Admins see everything school-wide, unless they ask about one student.
    return { students, sectionIds, everything: hasRole(viewing, "admin") && !studentId };
  };
  const audienceIncludes = (audience: Audience, students: NewPerson[], sectionIds: Set<string>) => {
    if (audience.scope === "school") return true;
    if (audience.scope === "grade")
      return students.some((s) => s.gradeLevel === audience.gradeLevel);
    return sectionIds.has(audience.sectionId);
  };

  return {
    db,
    os,
    viewer,
    guardianshipsOf,
    childrenOf,
    admin,
    isStaff,
    stamp,
    personById,
    teachesSection,
    assertCanSeeStudent,
    studentWork,
    within,
    coversSection,
    onRegister,
    sectionFor,
    assertNotOwnChild,
    bookOf,
    assignmentMeta,
    submissions,
    periodForDue,
    assignmentOf,
    seenBy,
    lineItemFor,
    resultOf,
    resultFor,
    reach,
    audienceIncludes,
  };
}

export type Helpers = ReturnType<typeof createHelpers>;
