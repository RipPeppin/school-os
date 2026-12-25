import { PersonId, type Person } from "./schemas.ts";
import { describe, expect, it } from "vitest";

import {
  type Decision,
  type Uncertain,
  applyDecisions,
  importPlanFor,
  importRefsFor,
  parseCsv,
  toCsv,
  proposeFamilies,
  readRows,
} from "./import.ts";

const header =
  "student_given_name,student_family_name,grade_level,guardian_given_name,guardian_family_name,guardian_email,guardian_phone";
const csv = (...lines: string[]) => [header, ...lines].join("\n");

describe("toCsv", () => {
  it("quotes cells, doubles quotes and joins rows with CRLF", () => {
    expect(
      toCsv([
        ["a", 'say "hi"'],
        [1, null],
      ]),
    ).toBe('"a","say ""hi"""\r\n"1",""');
  });

  it("stops a spreadsheet running a cell as a formula", () => {
    expect(toCsv([["=SUM(A1)", "+1", "-x", "@cmd", "\tx", "\rx"]])).toBe(
      `"'=SUM(A1)","'+1","'-x","'@cmd","'\tx","'\rx"`,
    );
  });

  it("leaves numbers alone, negative ones too", () => {
    expect(toCsv([[-3, 4.5]])).toBe('"-3","4.5"');
  });
});

describe("parseCsv", () => {
  it("handles quotes, commas, newlines and Arabic", () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n"line\nbreak",عمر,\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["line\nbreak", "عمر", ""],
    ]);
  });
});

describe("readRows", () => {
  it("reports problems by line in plain codes", () => {
    const { rows, problems } = readRows(
      csv(
        "Omar,Haddad,7,Rania,Haddad,rania@example.com,",
        ",Haddad,7,,,,",
        "Sara,Khan,13,,,,",
        "Ali,Khan,K,Asma,Khan,,(813) 555-0101",
      ),
    );
    expect(rows.map((r) => r.line)).toEqual([2, 5]);
    expect(rows[1]!.student.gradeLevel).toBe(0);
    expect(problems).toEqual([
      { line: 3, level: "error", code: "noStudentName" },
      { line: 4, level: "error", code: "badGrade", detail: "13" },
    ]);
  });

  it("numbers lines as the spreadsheet does when it has blank rows", () => {
    const { rows, problems } = readRows(
      csv(",,,,,,", "Omar,Haddad,7,Rania,Haddad,rania@example.com,", "", "Sara,Khan,13,,,,"),
    );
    expect(rows.map((r) => r.line)).toEqual([3]);
    expect(problems).toEqual([{ line: 5, level: "error", code: "badGrade", detail: "13" }]);
  });

  it("reads any file's columns through a mapping to the template fields", () => {
    const file =
      "Pupil,Surname,Year,Parent,Parent surname,E-mail,Mobile,Ref\nOmar,حداد,7,Rania,حداد,rania@example.com,,S-9";
    const mapping = {
      student_given_name: "Pupil",
      student_family_name: "surname",
      grade_level: "Year",
      guardian_given_name: "Parent",
      guardian_family_name: "Parent surname",
      guardian_email: "E-mail",
      guardian_phone: "Mobile",
      student_id: "Ref",
    };
    const { rows, problems } = readRows(file, mapping);
    expect(problems).toEqual([]);
    expect(rows[0]!.student).toEqual({
      givenName: "Omar",
      familyName: "حداد",
      gradeLevel: 7,
      sourceId: "S-9",
    });
  });

  it("rejects a file without the template columns", () => {
    expect(readRows("name,grade\nOmar,7").problems[0]!.code).toBe("missingColumns");
  });
});

describe("proposeFamilies", () => {
  it("joins children who share a guardian email or phone, even transitively", () => {
    const { rows } = readRows(
      csv(
        "Omar,Haddad,7,Rania,Haddad,rania@example.com,813-555-0101",
        "Huda,Haddad,3,Samir,Haddad,samir@example.com,(813) 555-0101",
        "Zayd,Haddad,1,Samir,Haddad,SAMIR@example.com,",
        "Ali,Khan,K,Asma,Khan,asma@example.com,",
      ),
    );
    const { families, uncertain } = proposeFamilies(rows, []);
    expect(families.map((f) => f.rowLines)).toEqual([[2, 3, 4], [5]]);
    expect(uncertain).toEqual([]);
  });

  it("never merges silently: same surname without a shared contact goes on the confirm list", () => {
    const { rows } = readRows(
      csv(
        "Omar,Haddad,7,Rania,Haddad,rania@example.com,",
        "Huda,Haddad,3,Samir,Haddad,samir@example.com,",
      ),
    );
    const { families, uncertain } = proposeFamilies(rows, []);
    expect(families).toHaveLength(2);
    expect(uncertain.map((u) => u.kind)).toEqual(["sameSurnameNoContact"]);
    expect(() => applyDecisions(families, uncertain, {})).toThrow("Undecided");
    expect(
      applyDecisions(families, uncertain, { [uncertain[0]!.id]: "join" }).families,
    ).toHaveLength(1);
    expect(
      applyDecisions(families, uncertain, { [uncertain[0]!.id]: "separate" }).families,
    ).toHaveLength(2);
  });

  it("flags one phone shared by different surnames, and students already in school-os", () => {
    const file = csv(
      "Omar,Haddad,7,Rania,Haddad,,8135550101",
      "Ali,Khan,K,Asma,Khan,,813 555 0101",
    );
    const existing = [
      {
        id: PersonId.parse("s1"),
        roles: ["student"],
        givenName: "Ali",
        familyName: "Khan",
        gradeLevel: 0,
        schoolId: "school",
        access: [],
      },
    ] satisfies Person[];
    const { uncertain } = proposeFamilies(readRows(file).rows, existing);
    expect(uncertain.map((u) => u.kind).sort()).toEqual([
      "possibleDuplicate",
      "sharedPhoneDifferentSurnames",
    ]);
    const dup = uncertain.find((u) => u.kind === "possibleDuplicate")!;
    const phone = uncertain.find((u) => u.kind === "sharedPhoneDifferentSurnames")!;
    const plan = importPlanFor(file, existing, { [dup.id]: "skip", [phone.id]: "join" });
    expect(plan.rowsSkipped).toEqual([{ line: 3, code: "decidedSkip" }]);
  });
});

describe("importPlanFor", () => {
  const parent: Person = {
    id: PersonId.parse("p-1"),
    schoolId: "s",
    givenName: "Huda",
    familyName: "Najjar",
    email: "family@example.org",
    roles: ["parent"],
    access: [],
  };

  it("adds a couple sharing one address with the address on the first guardian only", () => {
    const plan = importPlanFor(
      csv(
        "Yusuf,Najjar,3,Huda,Najjar,family@example.org,",
        "Yusuf,Najjar,3,Omar,Najjar,family@example.org,",
      ),
      [],
      {},
    );
    expect(plan.families).toHaveLength(1);
    expect(plan.families[0]!.students).toHaveLength(1);
    expect(plan.families[0]!.guardians.map((g) => [g.givenName, g.email])).toEqual([
      ["Huda", "family@example.org"],
      ["Omar", undefined],
    ]);
  });

  it("reuses someone already here only when the name matches their address", () => {
    const file = csv(
      "Maryam,Najjar,1,Huda,Najjar,FAMILY@example.org,",
      "Maryam,Najjar,1,Omar,Najjar,family@example.org,",
    );
    const proposal = proposeFamilies(readRows(file).rows, [parent]);
    const decisions = Object.fromEntries(
      proposal.uncertain.map((u) => [u.id, "separate" as const]),
    );
    const [fam] = importPlanFor(file, [parent], decisions).families;
    expect(fam!.guardians.map((g) => [g.givenName, g.existingId, g.email])).toEqual([
      ["Huda", "p-1", "family@example.org"],
      ["Omar", undefined, undefined],
    ]);
  });
});

describe("re-running an import", () => {
  const withId = (...lines: string[]) => [`student_id,${header}`, ...lines].join("\n");
  const yusuf: Person = {
    id: PersonId.parse("p-yusuf"),
    schoolId: "s",
    givenName: "Yusuf",
    familyName: "Najjar",
    gradeLevel: 3,
    roles: ["student"],
    access: [],
  };
  const huda: Person = {
    id: PersonId.parse("p-huda"),
    schoolId: "s",
    givenName: "Huda",
    familyName: "Najjar",
    email: "huda@example.org",
    roles: ["parent"],
    access: [],
  };
  const known = {
    refs: [
      { kind: "person" as const, source: "csv", sourceId: "S-1", recordId: yusuf.id },
      {
        kind: "person" as const,
        source: "csv-guardian",
        sourceId: `${yusuf.id}/huda najjar`,
        recordId: huda.id,
      },
    ],
    families: [{ id: "f-1", studentIds: [yusuf.id], guardianIds: [huda.id] }],
    links: [{ guardianId: huda.id, studentId: yusuf.id }],
  };
  /** What a finished import leaves here, for these children and parents in one family. */
  const after = (file: string, children: Person[], parents: Person[]) => {
    const links = parents.flatMap((g) =>
      children.map((s) => ({ guardianId: g.id, studentId: s.id })),
    );
    const families = [
      { id: "f-1", studentIds: children.map((s) => s.id), guardianIds: parents.map((g) => g.id) },
    ];
    const plan = importPlanFor(file, [], {});
    const refs = plan.families.flatMap((fam) =>
      importRefsFor(
        fam,
        children.map((s) => s.id),
        parents.map((g) => g.id),
      ),
    );
    return { refs, families, links };
  };
  const changing = (plan: ReturnType<typeof importPlanFor>) =>
    plan.changes.filter((c) => c.action !== "skip");

  it("updates a student found by source ID instead of adding them again", () => {
    const file = withId("S-1,Yusuf,Najjar,4,Huda,Najjar,huda@example.org,");
    expect(proposeFamilies(readRows(file).rows, [yusuf, huda], known.refs).uncertain).toEqual([]);
    const plan = importPlanFor(file, [yusuf, huda], {}, known);
    expect(plan.families[0]).toMatchObject({
      existingFamilyId: "f-1",
      students: [{ existingId: "p-yusuf", gradeLevel: 4, sourceId: "S-1" }],
      guardians: [{ existingId: "p-huda" }],
    });
    expect(plan.changes).toEqual([
      { line: 2, record: "student", action: "update", name: "Yusuf Najjar", gradeLevel: 4 },
      { line: 2, record: "guardian", action: "skip", name: "Huda Najjar", reason: "alreadyHere" },
    ]);
  });

  it("lists nothing to do for the file it just imported, and a mixed file's real changes only", () => {
    const maryam: Person = { ...yusuf, id: PersonId.parse("p-maryam"), givenName: "Maryam" };
    const rows = [
      "S-1,Yusuf,Najjar,3,Huda,Najjar,huda@example.org,",
      "S-2,Maryam,Najjar,3,Huda,Najjar,huda@example.org,",
    ];
    const people = [yusuf, maryam, huda];
    const here = after(withId(...rows), [yusuf, maryam], [huda]);
    expect(changing(importPlanFor(withId(...rows), people, {}, here))).toEqual([]);

    const mixed = withId(
      ...rows,
      "S-1,Yusuf,Najjar,3,Omar,Najjar,huda@example.org,",
      "S-3,Idris,Okafor,1,Chidi,Okafor,chidi@example.org,",
      "S-4,,Okafor,1,,,,",
    );
    const plan = importPlanFor(mixed, people, {}, here);
    expect(changing(plan).map((c) => [c.line, c.record, c.action, c.name, c.child])).toEqual([
      [4, "guardian", "create", "Omar Najjar", undefined],
      // One family's parents are linked to all its children, so both are named.
      [4, "link", "create", "Omar Najjar", "Yusuf Najjar"],
      [4, "link", "create", "Omar Najjar", "Maryam Najjar"],
      [5, "family", "create", "Okafor family", undefined],
      [5, "student", "create", "Idris Okafor", undefined],
      [5, "guardian", "create", "Chidi Okafor", undefined],
    ]);
    expect(plan.rowsSkipped).toEqual([{ line: 6, code: "noStudentName" }]);
  });

  it("lists a new link between a parent and a child who are both here, and only the missing one", () => {
    const maryam: Person = { ...yusuf, id: PersonId.parse("p-maryam"), givenName: "Maryam" };
    const file = withId(
      "S-1,Yusuf,Najjar,3,Huda,Najjar,huda@example.org,",
      "S-2,Maryam,Najjar,3,Huda,Najjar,huda@example.org,",
    );
    const here = after(file, [yusuf, maryam], [huda]);
    const link = {
      line: 3,
      record: "link",
      action: "create",
      name: "Huda Najjar",
      child: "Maryam Najjar",
      flag: "newLink",
    };
    const people = [yusuf, maryam, huda];
    const missing = { ...here, links: here.links.slice(0, 1) };
    expect(changing(importPlanFor(file, people, {}, missing))).toEqual([link]);
    // Without the parent role she can't see either child, so the import gives her both.
    const staff: Person[] = [yusuf, maryam, { ...huda, roles: ["teacher"] }];
    expect(changing(importPlanFor(file, staff, {}, here))).toEqual([
      { ...link, line: 2, child: "Yusuf Najjar" },
      link,
    ]);
  });

  it("lists a child who joins their brother's family, when their parent is linked to both", () => {
    const maryam: Person = { ...yusuf, id: PersonId.parse("p-maryam"), givenName: "Maryam" };
    const file = withId(
      "S-1,Yusuf,Najjar,3,Huda,Najjar,huda@example.org,",
      "S-2,Maryam,Najjar,3,Huda,Najjar,huda@example.org,",
    );
    const families = [
      { id: "f-1", studentIds: [yusuf.id], guardianIds: [huda.id] },
      { id: "f-2", studentIds: [maryam.id], guardianIds: [huda.id] },
    ];
    const here = { ...after(file, [yusuf, maryam], [huda]), families };
    expect(changing(importPlanFor(file, [yusuf, maryam, huda], {}, here))).toEqual([
      { line: 3, record: "family", action: "update", name: "Maryam Najjar", reason: "joinsFamily" },
    ]);
  });

  it("updates a child on several rows once, to what the last row has", () => {
    const homes = ["Huda,Najjar,huda@", "Sami,Haddad,sami@", "Omar,Okafor,omar@"];
    for (const [grades, line, gradeLevel] of [
      [[4, 4], 3, 4],
      [[5, 6], 3, 6],
      [[5, 6, 5], 4, 5],
      // The last row has what is here. The other row can't change it, or each run would swap the two.
      [[5, 3], 3, undefined],
    ] as const) {
      const file = withId(...grades.map((g, i) => `S-1,Yusuf,Najjar,${g},${homes[i]}example.org,`));
      const plan = importPlanFor(file, [yusuf, huda], {}, known);
      expect(plan.families).toHaveLength(grades.length);
      expect(plan.changes.filter((c) => c.record === "student")).toEqual([
        {
          line,
          record: "student",
          name: "Yusuf Najjar",
          ...(gradeLevel
            ? { action: "update", gradeLevel }
            : { action: "skip", reason: "unchanged" }),
        },
      ]);
      expect(plan.updates).toEqual(
        gradeLevel ? [{ id: yusuf.id, givenName: "Yusuf", familyName: "Najjar", gradeLevel }] : [],
      );
    }
  });

  it("names people here as they will be after the import, on every line", () => {
    const names = (plan: ReturnType<typeof importPlanFor>) =>
      plan.changes.map((c) => [c.record, c.reason, c.name, c.child]);
    // The email is Huda Najjar's.
    const other = "Huda,Okafor,huda@example.org,";
    const teacher: Person = { ...huda, roles: ["teacher"] };
    expect(names(importPlanFor(withId(`S-8,Amal,Okafor,1,${other}`), [teacher], {}))).toEqual([
      ["family", undefined, "Okafor family", undefined],
      ["student", undefined, "Amal Okafor", undefined],
      ["guardian", "becomesParent", "Huda Najjar", undefined],
    ]);
    // Joining a family, in a family read before the row that renames the child.
    const maryam: Person = { ...yusuf, id: PersonId.parse("p-maryam"), givenName: "Maryam" };
    const file = withId(
      `S-1,Yusuf,Najjar,3,${other}`,
      `S-2,Maryam,Najjar,3,${other}`,
      "S-2,Miriam,Najjar,3,Sami,Haddad,sami@example.org,",
    );
    const here = {
      refs: [
        ...known.refs,
        { kind: "person" as const, source: "csv", sourceId: "S-2", recordId: maryam.id },
      ],
      families: known.families,
      links: [...known.links, { guardianId: huda.id, studentId: maryam.id }],
    };
    expect(names(importPlanFor(file, [yusuf, maryam, huda], {}, here))).toEqual([
      ["student", "matched", "Yusuf Najjar", undefined],
      ["student", undefined, "Miriam Najjar", undefined],
      ["guardian", "alreadyHere", "Huda Najjar", undefined],
      ["family", "joinsFamily", "Miriam Najjar", undefined],
      ["family", undefined, "Haddad family", undefined],
      ["guardian", undefined, "Sami Haddad", undefined],
      ["link", undefined, "Sami Haddad", "Miriam Najjar"],
    ]);
  });

  it("lists someone here who becomes a parent once, by a link when there is one", () => {
    const teacher: Person = { ...huda, roles: ["teacher"] };
    const first = "S-8,Amal,Najjar,1,Huda,Najjar,huda@example.org,";
    const role = {
      line: 2,
      record: "guardian",
      action: "update",
      name: "Huda Najjar",
      reason: "becomesParent",
    };
    const plan = importPlanFor(withId(first), [teacher], {});
    expect(changing(plan).filter((c) => c.record !== "family")).toEqual([
      { line: 2, record: "student", action: "create", name: "Amal Najjar" },
      role,
    ]);
    expect(plan.newParents).toEqual([huda.id]);
    // The link to a child already here says it.
    const both = withId(first, "S-1,Yusuf,Najjar,3,Huda,Najjar,huda@example.org,");
    const linking = importPlanFor(both, [yusuf, teacher], {}, { refs: known.refs });
    expect(linking.changes.filter((c) => c.reason === "becomesParent")).toEqual([]);
    expect(linking.changes.filter((c) => c.record === "link")).toHaveLength(1);
    expect(linking.newParents).toEqual([huda.id]);
  });

  it("flags an update to a student edited in school-os since their last import", () => {
    const file = withId("S-1,Yusuf,Najjar,4,Huda,Najjar,huda@example.org,");
    const plan = importPlanFor(file, [yusuf, huda], {}, { ...known, edited: [yusuf.id] });
    expect(plan.changes[0]).toEqual({
      line: 2,
      record: "student",
      action: "update",
      name: "Yusuf Najjar",
      gradeLevel: 4,
      flag: "editedSinceImport",
    });
  });

  it("skips an unchanged student and lists rows that can't import with their reason", () => {
    const file = withId("S-1,Yusuf,Najjar,3,Huda,Najjar,huda@example.org,", "S-2,,Najjar,3,,,,");
    const plan = importPlanFor(file, [yusuf, huda], {}, known);
    expect(plan.changes).toContainEqual({
      line: 2,
      record: "student",
      action: "skip",
      name: "Yusuf Najjar",
      reason: "unchanged",
    });
    expect(plan.rowsSkipped).toEqual([{ line: 3, code: "noStudentName" }]);
  });

  it("doesn't ask again about families that are all already imported", () => {
    const amal: Person = { ...yusuf, id: PersonId.parse("p-amal"), givenName: "Amal" };
    const refs = [...known.refs, { ...known.refs[0]!, sourceId: "S-9", recordId: amal.id }];
    const file = withId(
      "S-1,Yusuf,Najjar,3,Huda,Najjar,huda@example.org,",
      "S-9,Amal,Najjar,3,Sami,Najjar,sami@example.org,",
    );
    expect(proposeFamilies(readRows(file).rows, [yusuf, amal, huda], refs).uncertain).toEqual([]);
  });

  it("adds a new sibling to the family already here", () => {
    const file = withId(
      "S-1,Yusuf,Najjar,3,Huda,Najjar,huda@example.org,",
      "S-2,Maryam,Najjar,1,Huda,Najjar,huda@example.org,",
    );
    const plan = importPlanFor(file, [yusuf, huda], {}, known);
    expect(plan.families).toHaveLength(1);
    expect(plan.families[0]!.existingFamilyId).toBe("f-1");
    expect(plan.changes.filter((c) => c.action === "create")).toEqual([
      { line: 3, record: "student", action: "create", name: "Maryam Najjar" },
    ]);
  });

  it("finds a guardian with no email or phone again by their child, so a re-run adds nobody twice", () => {
    const sami: Person = {
      ...huda,
      id: PersonId.parse("p-sami"),
      givenName: "Sami",
      email: undefined,
    };
    const file = withId("S-1,Yusuf,Najjar,3,Sami,Najjar,,");
    const first = importPlanFor(file, [yusuf], {}, { refs: known.refs });
    const [fam] = first.families;
    // What the commit stores: the student's source ID and the guardian keyed by the child.
    const refs = importRefsFor(fam!, [yusuf.id], [sami.id]);
    expect(refs).toContainEqual(
      expect.objectContaining({ source: "csv-guardian", recordId: sami.id }),
    );

    const again = importPlanFor(file, [yusuf, sami], {}, { refs: [...known.refs, ...refs] });
    expect(again.families[0]!.guardians).toEqual([
      expect.objectContaining({ existingId: sami.id }),
    ]);
    expect(again.changes).toContainEqual(
      expect.objectContaining({ record: "guardian", action: "skip", reason: "alreadyHere" }),
    );
  });

  it("links a row to a student already here when the office says it is the same student", () => {
    const file = withId("S-7,Yusuf,Najjar,3,Huda,Najjar,huda@example.org,");
    const { uncertain } = proposeFamilies(readRows(file).rows, [yusuf, huda]);
    const dup = uncertain.find((u) => u.kind === "possibleDuplicate")!;
    const plan = importPlanFor(
      file,
      [yusuf, huda],
      { [dup.id]: "same" },
      { families: known.families, links: known.links },
    );
    const [fam] = plan.families;
    expect(fam!.students).toEqual([expect.objectContaining({ existingId: yusuf.id })]);
    // Nothing about him changes, but his ID in the file is stored, so the import has work to do.
    expect(changing(plan)).toEqual([
      { line: 2, record: "student", action: "update", name: "Yusuf Najjar", reason: "matched" },
    ]);
    const refs = importRefsFor(fam!, [yusuf.id], [huda.id]);
    expect(refs).toContainEqual({
      kind: "person",
      source: "csv",
      sourceId: "S-7",
      recordId: yusuf.id,
    });
    // The next run finds them by that source ID and asks nothing.
    expect(proposeFamilies(readRows(file).rows, [yusuf, huda], refs).uncertain).toEqual([]);
  });

  it("re-runs a file with no student IDs without asking again or adding anyone twice", () => {
    const maryam: Person = { ...yusuf, id: PersonId.parse("p-maryam"), givenName: "Maryam" };
    const file = csv(
      "Yusuf,Najjar,3,Huda,Najjar,huda@example.org,813-555-0101",
      "Maryam,Najjar,3,Huda,Najjar,huda@example.org,813-555-0101",
    );
    const first = importPlanFor(file, [], {});
    expect(first.undecided).toBe(0);
    // What the first commit stores for its new people.
    const refs = importRefsFor(first.families[0]!, [yusuf.id, maryam.id], [huda.id]);
    const people = [yusuf, maryam, { ...huda, phone: "813-555-0101" }];
    const families = [{ id: "f-1", studentIds: [yusuf.id, maryam.id], guardianIds: [huda.id] }];

    const { uncertain } = proposeFamilies(readRows(file).rows, people, refs, families);
    expect(uncertain).toEqual([]);
    const links = [yusuf, maryam].map((s) => ({ guardianId: huda.id, studentId: s.id }));
    const again = importPlanFor(file, people, {}, { refs, families, links });
    expect(again.families[0]!.existingFamilyId).toBe("f-1");
    expect(changing(again)).toEqual([]);
  });

  it("remembers a same student with no student ID, so the next run matches them without asking", () => {
    const file = csv("Yusuf,Najjar,3,Huda,Najjar,huda@example.org,");
    const families = [{ id: "f-1", studentIds: [yusuf.id], guardianIds: [huda.id] }];
    const { uncertain } = proposeFamilies(readRows(file).rows, [yusuf, huda], [], families);
    expect(uncertain.map((u) => u.kind)).toEqual(["possibleDuplicate"]);
    const plan = importPlanFor(file, [yusuf, huda], { [uncertain[0]!.id]: "same" }, { families });
    const refs = importRefsFor(plan.families[0]!, [yusuf.id], [huda.id]);

    expect(proposeFamilies(readRows(file).rows, [yusuf, huda], refs, families).uncertain).toEqual(
      [],
    );
    const again = importPlanFor(file, [yusuf, huda], {}, { refs, families });
    expect(again.families[0]!.students).toEqual([
      expect.objectContaining({ existingId: yusuf.id }),
    ]);
  });

  it("asks before giving a guardian here other children than the ones they already have", () => {
    const file = withId("S-2,Maryam,Haddad,1,Huda,Najjar,huda@example.org,");
    const { uncertain } = proposeFamilies(
      readRows(file).rows,
      [yusuf, huda],
      known.refs,
      known.families,
    );
    const asked = uncertain.find((u) => u.kind === "guardianOtherChildren");
    expect(asked).toMatchObject({ lines: [2], detail: "Huda Najjar" });
    expect(importPlanFor(file, [yusuf, huda], {}, known).undecided).toBe(1);
    expect(importPlanFor(file, [yusuf, huda], { [asked!.id]: "skip" }, known).families).toEqual([]);

    // Listed with a child they already have, a new sibling is no question.
    const sibling = withId(
      "S-1,Yusuf,Najjar,3,Huda,Najjar,huda@example.org,",
      "S-2,Maryam,Najjar,1,Huda,Najjar,huda@example.org,",
    );
    expect(
      proposeFamilies(readRows(sibling).rows, [yusuf, huda], known.refs, known.families).uncertain,
    ).toEqual([]);
  });
});

describe("a new child on several rows", () => {
  const withId = (...lines: string[]) => [`student_id,${header}`, ...lines].join("\n");
  const noor: Person = {
    id: PersonId.parse("p-noor"),
    schoolId: "s",
    givenName: "Noor",
    familyName: "Rahal",
    gradeLevel: 5,
    roles: ["student"],
    access: [],
  };

  it("asks once whether rows with one ID are the student already here", () => {
    const file = withId(
      "Z-1,Noor,Rahal,5,Hala,First,hala@example.org,",
      "Z-1,Noor,Rahal,5,Tariq,Second,tariq@example.org,",
    );
    const { uncertain } = proposeFamilies(readRows(file).rows, [noor]);
    expect(uncertain).toMatchObject([{ kind: "possibleDuplicate", lines: [2, 3] }]);
    const students = (answer: "same" | "add") =>
      importPlanFor(file, [noor], { [uncertain[0]!.id]: answer }).families.map((f) =>
        f.students.map((s) => s.existingId),
      );
    expect(students("same")).toEqual([[noor.id], [noor.id]]);
    expect(students("add")).toEqual([[undefined], [undefined]]);
  });

  it("asks about one ID with different names in one family too", () => {
    const file = withId(
      "Z-1,Noor,Rahal,5,Hala,Rahal,hala@example.org,",
      "Z-1,Amal,Rahal,5,Hala,Rahal,hala@example.org,",
    );
    const { uncertain } = proposeFamilies(readRows(file).rows, []);
    expect(uncertain).toMatchObject([
      { kind: "sameIdDifferentDetails", lines: [2, 3], detail: "Z-1" },
    ]);
    expect(importPlanFor(file, [], { [uncertain[0]!.id]: "skip" }).families).toEqual([]);
  });

  it("keeps the ID when a row without one comes first in the family", () => {
    const file = withId(
      ",Noor,Rahal,5,Hala,First,home@example.org,",
      "Z-1,Noor,Rahal,5,Omar,First,home@example.org,",
      "Z-1,Noor,Rahal,5,Tariq,Second,tariq@example.org,",
    );
    const plan = importPlanFor(file, [], {});
    expect(plan.undecided).toBe(0);
    expect(plan.families.map((f) => f.students.map((s) => s.sourceId))).toEqual([["Z-1"], ["Z-1"]]);
    expect(plan.changes.filter((c) => c.record === "student")).toHaveLength(1);
  });

  it("keeps two children apart when their families are one but the office says they are two", () => {
    const file = csv(
      "Noor,Rahal,5,Hala,Rahal,hala@example.org,",
      "Noor,Rahal,5,Tariq,Rahal,tariq@example.org,",
    );
    const { uncertain } = proposeFamilies(readRows(file).rows, []);
    expect(uncertain.map((u) => u.kind)).toEqual(["sameSurnameNoContact", "sameNameNoId"]);
    const [family, child] = uncertain.map((u) => u.id);
    const students = (answer: "same" | "add") =>
      importPlanFor(file, [], { [family!]: "join", [child!]: answer }).families.map((f) =>
        f.students.map((s) => s.line),
      );
    expect(students("add")).toEqual([[2, 3]]);
    expect(students("same")).toEqual([[3]]);
  });
});

describe("a row left out", () => {
  const person = (id: string, p: Partial<Person>): Person => ({
    id: PersonId.parse(id),
    schoolId: "s",
    givenName: "Kai",
    familyName: "Other",
    gradeLevel: 6,
    roles: ["student"],
    access: [],
    ...p,
  });
  const pat = person("p-pat", {
    givenName: "Pat",
    familyName: "East",
    email: "mwest@example.org",
    roles: ["parent"],
  });
  const zed = person("p-zed", { givenName: "Zed" });
  const known = {
    families: [{ id: "f-1", studentIds: [zed.id], guardianIds: [pat.id] }],
    links: [{ guardianId: pat.id, studentId: zed.id }],
  };
  const mary = "Mary,West,mwest@example.org,";
  const john = "John,East,,8135550188";
  // Shares a contact with each of the two other families.
  const both = "East,mwest@example.org,8135550188";
  const fran = "Fran,Lake,fother@example.org,";
  const two = [`V1,Alice,Bridge,4,${mary}`, `V2,Bob,Bridge,6,${john}`];

  it.each<{ why: string; kind?: string; rows: string[]; out: string[]; people?: Person[] }>([
    {
      why: "one ID with two names",
      kind: "sameIdDifferentDetails",
      rows: two,
      out: [`V3,Kai,Other,6,John,${both}`, `V3,Leo,Other,5,${fran}`],
    },
    {
      why: "one name with no ID",
      kind: "sameNameNoId",
      rows: two,
      out: [`,Kai,Other,6,John,${both}`, `,Kai,Other,6,${fran}`],
    },
    {
      why: "a student who may be here",
      kind: "possibleDuplicate",
      rows: two,
      out: [`V3,Kai,Other,6,John,${both}`],
      people: [person("p-kai", {})],
    },
    {
      why: "a parent here with other children",
      kind: "guardianOtherChildren",
      rows: two,
      out: [`V3,Kai,Other,6,Pat,${both}`],
      people: [pat, zed],
    },
    {
      why: "a phone with two family names",
      kind: "sharedPhoneDifferentSurnames",
      rows: [`V1,Alice,Bridge,4,${mary}`],
      out: [`V2,Bob,Bridge,6,${john}`, "V3,Kai,Other,6,Fran,Lake,,8135550188"],
    },
    { why: "a wrong grade", rows: two, out: [`V3,Kai,Other,66,John,${both}`] },
    { why: "no student name", rows: two, out: [`V3,,Other,6,John,${both}`] },
    {
      why: "a question only the other rows raise",
      kind: "sameIdDifferentDetails",
      rows: [`,Alice,Bridge,4,${mary}`, `,Alice,Bridge,4,${john}`],
      out: [`V3,Kai,Other,6,John,${both}`, `V3,Leo,Other,5,${fran}`],
    },
  ])("changes nothing: $why", ({ kind, rows, out, people = [] }) => {
    const file = [`student_id,${header}`, ...out, ...rows].join("\n");
    // The same rows on the same lines, with the others blank.
    const without = [`student_id,${header}`, ...out.map(() => ",,,,,,,"), ...rows].join("\n");
    const { uncertain } = proposeFamilies(readRows(file).rows, people, [], known.families);
    expect(uncertain.map((u) => u.kind)).toEqual(kind ? [kind] : []);
    const skip = Object.fromEntries(uncertain.map((u) => [u.id, "skip" as const]));
    const plan = (text: string, answers: typeof skip) => {
      const { proposal, rowsSkipped, ...rest } = importPlanFor(text, people, answers, known);
      const open = proposal.uncertain.filter((u) => !answers[u.id]).map((u) => u.kind);
      return { rest, open, families: proposal.families, skipped: rowsSkipped.length };
    };
    const left = plan(file, skip);
    const never = plan(without, {});
    expect({ ...left, skipped: 0 }).toEqual({ ...never, skipped: 0 });
    expect(left.skipped).toBe(left.rest.undecided ? 0 : out.length);
    expect(left.rest.undecided + left.rest.families.length).toBeGreaterThan(0);
  });
});

describe("an answer to a question that changes", () => {
  const person = (id: string, p: Partial<Person>): Person => ({
    id: PersonId.parse(id),
    schoolId: "s",
    givenName: "Kai",
    familyName: "Other",
    gradeLevel: 6,
    roles: ["student"],
    access: [],
    ...p,
  });
  const pat = person("p-pat", {
    givenName: "Pat",
    familyName: "East",
    email: "pat@example.org",
    roles: ["parent"],
  });
  const zed = person("p-zed", { givenName: "Zed" });
  const known = { families: [{ id: "f-1", studentIds: [zed.id], guardianIds: [pat.id] }] };
  const mary = "Mary,West,mwest@example.org,";
  const john = "John,East,,8135550188";
  // The rows with ID T2 are left out. The first of them joins Mary's family to John's.
  const t2 = (guardian: string) => [
    `T2,Bo,Left,5,${guardian}`,
    "T2,Di,Left,4,Joy,Lake,joy@example.org,",
  ];
  const bridge = t2("John,East,mwest@example.org,8135550188");

  it.each<{
    kind: Uncertain["kind"];
    how: string;
    answer: Decision;
    rows: string[];
    before: number[];
    after: number[][];
    people?: Person[];
  }>([
    {
      kind: "sameNameNoId",
      how: "grows",
      answer: "same",
      rows: [
        `,Ali,Twins,4,${mary}`,
        `,Ali,Twins,4,${john}`,
        "T1,Ali,Twins,4,Will,C,a3@example.org,",
        ...["T2,Ali,Twins,4,Dan,D,a4@example.org,", "T2,Bo,Other,5,Joy,E,a5@example.org,"],
      ],
      before: [2, 3],
      after: [[2, 3, 4]],
    },
    {
      kind: "sameNameNoId",
      how: "splits a family",
      answer: "add",
      rows: [
        `,Ali,Twins,4,${mary}`,
        `,Ali,Twins,4,${john}`,
        ",Ali,Twins,4,Will,C,a3@example.org,",
        ...bridge,
      ],
      before: [2, 3, 4],
      after: [[2, 3, 4]],
    },
    {
      kind: "possibleDuplicate",
      how: "shrinks",
      answer: "same",
      rows: [`,Kai,Other,6,${mary}`, `,Kai,Other,6,${john}`, ...bridge],
      before: [2, 3],
      after: [[2], [3]],
      people: [person("p-kai", {})],
    },
    {
      kind: "sameIdDifferentDetails",
      how: "shrinks",
      answer: "same",
      rows: [
        `Z1,Kai,Other,6,${mary}`,
        "Z1,Leo,Other,6,Fran,Hill,fran@example.org,",
        `,Kai,Other,6,${john}`,
        ...bridge,
      ],
      before: [2, 3, 4],
      after: [[2, 3]],
    },
    {
      kind: "sameSurnameNoContact",
      how: "splits a family",
      answer: "join",
      rows: [
        `V1,Alice,Bridge,4,${mary}`,
        "V2,Bob,Bridge,6,John,West,,8135550188",
        "V3,Cy,Bridge,2,Will,West,a3@example.org,",
        ...bridge,
      ],
      // Line 5 joins Mary's family to John's, so it is asked about with them.
      before: [2, 3, 5, 4],
      after: [
        [2, 3],
        [2, 4],
        [3, 4],
      ],
    },
    {
      kind: "sharedPhoneDifferentSurnames",
      how: "shrinks",
      answer: "join",
      rows: [
        `V1,Alice,Bridge,4,${john}`,
        "V2,Bob,Bridge,6,Ann,Hill,,8135550188",
        `V3,Cy,Bridge,2,${mary}`,
        ...bridge,
      ],
      before: [2, 3, 4, 5],
      after: [[2, 3]],
    },
    {
      kind: "guardianOtherChildren",
      how: "shrinks",
      answer: "add",
      rows: ["V1,Alice,Bridge,4,Pat,East,pat@example.org,", ...t2("Pat,East,pat@example.org,")],
      before: [2, 3],
      after: [[2]],
      people: [pat, zed],
    },
  ])("doesn't count: $kind $how", ({ kind, answer, rows, before, after, people = [] }) => {
    const file = [`student_id,${header}`, ...rows].join("\n");
    const run = (answers: Record<string, Decision>) => {
      const { proposal, ...plan } = importPlanFor(file, people, answers, known);
      return { plan, open: proposal.uncertain.filter((u) => !answers[u.id]) };
    };
    const { open } = run({});
    const mine = open.filter((u) => u.kind === kind && u.detail !== "T2");
    expect(mine.map((u) => u.lines)).toEqual([before]);
    const leave = open.find((u) => u.detail === "T2")!;
    const all = Object.fromEntries(open.map((u) => [u.id, u.id === leave.id ? "same" : answer]));
    const kept = run(all);
    expect(kept.open).toEqual([]);

    // Leaving out T2 makes it another question, which stops the import until it is answered.
    const left = run({ ...all, [leave.id]: "skip" });
    expect(left.open.filter((u) => u.kind === kind).map((u) => u.lines)).toEqual(after);
    expect(left.plan).toMatchObject({ undecided: left.open.length, families: [], changes: [] });
    // One round of answers finishes it.
    const rest = Object.fromEntries(left.open.map((u) => [u.id, answer]));
    const done = run({ ...all, [leave.id]: "skip", ...rest });
    expect(done.open).toEqual([]);
    expect(done.plan.undecided).toBe(0);
    // Taking T2 back brings back the first question with its answer. The later answers no longer count.
    expect(run({ ...all, ...rest })).toEqual(kept);
  });

  it("asks again when the person here is another one", () => {
    const file = csv(`Kai,Other,6,${mary}`);
    const [asked] = proposeFamilies(readRows(file).rows, [person("p-1", {})]).uncertain;
    const plan = importPlanFor(file, [person("p-2", {})], { [asked!.id]: "same" });
    expect(plan.undecided).toBe(1);
  });
});

describe("names split differently", () => {
  it("are different names, with one ID or none", () => {
    const rows = (id: string) =>
      [
        `student_id,${header}`,
        `${id},Mary Ann,White,3,Hala,First,hala@example.org,`,
        `${id},Mary,Ann White,3,Tariq,Second,tariq@example.org,`,
      ].join("\n");
    expect(proposeFamilies(readRows(rows("XX")).rows, []).uncertain).toMatchObject([
      { kind: "sameIdDifferentDetails", lines: [2, 3] },
    ]);
    const plan = importPlanFor(rows(""), [], {});
    expect(plan.undecided).toBe(0);
    const refs = plan.families.flatMap((f) => f.students.flatMap((s) => s.sources));
    expect(new Set(refs.map((r) => r.sourceId)).size).toBe(2);
  });
});

describe("a big file", () => {
  it("looks students up without searching the whole school for every row", () => {
    let reads = 0;
    const existing = Array.from({ length: 300 }, (_, i): Person => ({
      get id() {
        reads++;
        return PersonId.parse(`p-${i}`);
      },
      schoolId: "s",
      givenName: `Child${i}`,
      familyName: "Haddad",
      gradeLevel: 3,
      roles: ["student"],
      access: [],
    }));
    const file = csv(
      ...existing.map((p, i) => `${p.givenName},Haddad,3,Parent${i},Family${i},g${i}@example.com,`),
    );
    const { rows } = readRows(file);
    reads = 0;
    const { uncertain } = proposeFamilies(rows, existing);
    expect(uncertain.filter((u) => u.kind === "possibleDuplicate")).toHaveLength(300);
    expect(reads).toBeLessThan(3000);
  });
});
