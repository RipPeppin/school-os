// Google's Classroom API through the adapter, with a stand-in for Google: no network, made-up data.
import { ClassroomError } from "@school-os/contract";
import { describe, expect, it } from "vitest";
import { googleClassroom } from "./classroom.ts";

type Answer = { status?: number; body: unknown };

/** A stand-in Google answering by path; `?pageToken=2` gets the second page. */
function google(answers: Record<string, Answer>) {
  const asked: string[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    asked.push(url.pathname + url.search);
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer t0ken");
    const key = url.pathname.replace("/v1/", "") + (url.searchParams.get("pageToken") ? "#2" : "");
    const a = answers[key] ?? { status: 404, body: {} };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200 });
  };
  return { asked, fetchFn };
}

const whole: Record<string, Answer> = {
  courses: { body: { courses: [{ id: "c1", name: "Math 4" }] } },
  "courses/c1": {
    body: {
      id: "c1",
      name: "Math 4",
      gradebookSettings: { gradeCategories: [{ id: "k1", name: "Homework" }] },
    },
  },
  "courses/c1/students": {
    body: {
      students: [
        {
          userId: "u1",
          profile: {
            name: { givenName: "Yusuf", familyName: "Test" },
            emailAddress: "y@x.example",
          },
        },
      ],
      nextPageToken: "2",
    },
  },
  "courses/c1/students#2": {
    body: {
      students: [{ userId: "u2", profile: { name: { givenName: "Sami", familyName: "Test" } } }],
    },
  },
  "courses/c1/courseWork": {
    body: {
      courseWork: [
        {
          id: "w1",
          title: "Fractions",
          maxPoints: 10,
          dueDate: { year: 2026, month: 12, day: 1 },
          creationTime: "2026-11-20T10:00:00Z",
          gradeCategory: { id: "k1", name: "Homework" },
        },
      ],
    },
  },
  "courses/c1/courseWork/-/studentSubmissions": {
    body: {
      studentSubmissions: [{ courseWorkId: "w1", userId: "u1", draftGrade: 9, assignedGrade: 8 }],
    },
  },
  "courses/c1/gradingPeriodSettings": {
    body: {
      gradingPeriods: [
        {
          id: "g1",
          title: "Q2",
          startDate: { year: 2026, month: 11, day: 1 },
          endDate: { year: 2027, month: 1, day: 31 },
        },
      ],
    },
  },
};

const problemOf = (p: Promise<unknown>) =>
  p.then(
    () => undefined,
    (e: unknown) => (e instanceof ClassroomError ? e.problem : e),
  );

describe("Google Classroom adapter", () => {
  it("reads a class whole, every page, read-only", async () => {
    const { asked, fetchFn } = google(whole);
    const cls = await googleClassroom("t0ken", fetchFn).read("c1");
    expect(cls).toEqual({
      course: { id: "c1", name: "Math 4" },
      students: [
        { userId: "u1", givenName: "Yusuf", familyName: "Test", email: "y@x.example" },
        { userId: "u2", givenName: "Sami", familyName: "Test" },
      ],
      categories: [{ id: "k1", name: "Homework" }],
      gradingPeriods: [{ id: "g1", startsOn: "2026-11-01", endsOn: "2027-01-31" }],
      coursework: [
        {
          id: "w1",
          title: "Fractions",
          maxPoints: 10,
          dueOn: "2026-12-01",
          createdOn: "2026-11-20",
          categoryId: "k1",
        },
      ],
      grades: [{ courseworkId: "w1", userId: "u1", draft: 9, returned: 8 }],
    });
    expect(asked.some((a) => a.includes("pageToken=2"))).toBe(true);
  });

  it("reads only a class the person teaches", async () => {
    const { asked, fetchFn } = google({ ...whole, courses: { body: { courses: [] } } });
    expect(await problemOf(googleClassroom("t0ken", fetchFn).read("c1"))).toEqual({
      kind: "refused",
    });
    expect(asked).toEqual([expect.stringContaining("teacherId=me")]);
  });

  it("lists only the classes the person teaches", async () => {
    const { asked, fetchFn } = google({
      courses: { body: { courses: [{ id: "c1", name: "Math 4" }] } },
    });
    expect(await googleClassroom("t0ken", fetchFn).courses()).toEqual([
      { id: "c1", name: "Math 4" },
    ]);
    expect(asked[0]).toContain("teacherId=me");
  });

  it("says why it can't read, and a partial read is a failure", async () => {
    const expired = google({ courses: { status: 401, body: {} } });
    expect(await problemOf(googleClassroom("t0ken", expired.fetchFn).courses())).toEqual({
      kind: "expired",
    });

    const scopes = google({
      courses: {
        status: 403,
        body: { error: { details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] } },
      },
    });
    expect(await problemOf(googleClassroom("t0ken", scopes.fetchFn).courses())).toMatchObject({
      kind: "missingScopes",
    });

    const refused = google({
      courses: { status: 403, body: { error: { status: "PERMISSION_DENIED" } } },
    });
    expect(await problemOf(googleClassroom("t0ken", refused.fetchFn).courses())).toEqual({
      kind: "refused",
    });

    // The second page of students fails: nothing comes back.
    const partial = google({ ...whole, "courses/c1/students#2": { status: 500, body: {} } });
    expect(await problemOf(googleClassroom("t0ken", partial.fetchFn).read("c1"))).toEqual({
      kind: "readFailed",
    });
  });
});
