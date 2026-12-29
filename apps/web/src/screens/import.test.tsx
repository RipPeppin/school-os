// @vitest-environment happy-dom-server
import { IMPORT_COLUMNS, IMPORT_OPTIONAL_COLUMNS } from "@school-os/contract";
import { expect, it } from "vitest";
import {
  buttons,
  choose,
  chooseFile,
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findText,
  queryText,
  renderApp,
  waitFor,
} from "../testing/app.tsx";

const COLUMNS = [...IMPORT_OPTIONAL_COLUMNS, ...IMPORT_COLUMNS];
// Made-up people only.
const ROWS = [
  "T-1,Adam,Haddad,3,Rana,Haddad,rana.h@example.com,813-555-0190",
  "T-2,Sara,Haddad,5,Rana,Haddad,rana.h@example.com,",
];

async function upload(header: string, rows = ROWS) {
  const input = await waitFor(
    () => document.querySelector<HTMLInputElement>("input[type=file]"),
    "the file chooser",
  );
  const csv = [header, ...rows].join("\n");
  await chooseFile(input, new File([csv], "students.csv", { type: "text/csv" }));
}

describeServer("importing students and families", () => {
  it("holds the import until every uncertain family is decided and the plan is checked", async () => {
    await renderApp("/import", DEMO.office);
    await click(await findButton("Try a sample file"));
    await findText("Needs your decision");

    const groups = () => [
      ...document.querySelectorAll<HTMLElement>("[role=group][aria-label=Decision]"),
    ];
    const check = () => buttons("Check what will happen")[0];
    expect(groups().length).toBeGreaterThan(1);
    expect(check()?.hasAttribute("disabled")).toBe(true);
    await findText(`Decide ${groups().length} more to import.`);

    for (const group of groups()) await click(group.querySelector("button")!);
    expect(queryText("more to import")).toBe(false);
    await click(check()!);
    await findButton(/^Import \d+ changes?$/);

    // Changing a decision throws the checked plan away, so the import can't run on a stale one.
    await click(groups()[0]!.querySelectorAll("button")[1]!);
    expect(buttons(/^Import \d+ changes?$/)).toHaveLength(0);
    await click(check()!);
    await click(await findButton(/^Import \d+ changes?$/));
    await findText("Import finished");
  });

  it("asks about a student someone else added since the file was read", async () => {
    await renderApp("/import", DEMO.office);
    const header = COLUMNS.join(",");
    const parent = "Rima,Sabbagh,rima.s@example.com,";
    await upload(header, [`N-1,Nabil,Sabbagh,3,${parent}`, `N-2,Lina,Sabbagh,5,${parent}`]);
    await findText("2 rows are ready to import");
    await fakeSchool(DEMO.principal).client.imports.commit({
      csv: [header, `OTHER-1,Nabil,Sabbagh,3,${parent}`].join("\n"),
      decisions: {},
    });

    await click(await findButton("Check what will happen"));
    await findText("Decide 1 more to import.");
    expect(queryText("Nothing to import")).toBe(false);
    expect(buttons(/^Import( \d+ changes?)?$/, document.querySelector("main")!)).toHaveLength(0);
    // The answer stays on the page, and the next check has something to do.
    await click(await findButton("Same student"));
    await click(await findButton("Check what will happen"));
    await click(await findButton("Import 2 changes"));
    await findText("Import finished");
    await findText("1 student added");
  });

  it("asks for a column it can't find by name, and remembers the choice", async () => {
    await renderApp("/import", DEMO.office);
    const header = COLUMNS.map((c) => (c === "grade_level" ? "Year" : c)).join(",");
    await upload(header);
    await findText("Match the columns");
    await findText("Still to choose: Grade.");
    expect((await findButton("Continue")).hasAttribute("disabled")).toBe(true);

    await choose("Grade", "Year");
    expect(queryText("Still to choose")).toBe(false);
    await click(await findButton("Continue"));
    await findText("2 rows are ready to import");

    // The same columns next time go straight to the review.
    await click(await findButton("Choose another file"));
    await upload(header);
    await findText("2 rows are ready to import");
  });

  it("reads a file whose header row ends in a comma", async () => {
    await renderApp("/import", DEMO.office);
    await upload(
      `${COLUMNS.join(",")},`,
      ROWS.map((r) => `${r},`),
    );
    await findText("2 rows are ready to import");
    expect(queryText("Match the columns")).toBe(false);
  });
});

describeServer("importing records", () => {
  it("names an empty required column by its label", async () => {
    await renderApp("/import", DEMO.principal);
    await click(await findButton("Staff"));
    await upload("staff_id,given_name,family_name,email", ["T-9,Adam,Haddad,"]);
    expect(await findText("The “Email” column is empty.")).toBeTruthy();
  });
});

describeServer("a file of only bad rows", () => {
  // Its first row is blank, so the first bad one is on line 3 of the spreadsheet.
  it.each([
    [
      "Classes",
      "section_id,course_name,subject,grade_level,room,days,starts_at,ends_at,teacher_email",
      [
        [
          "A-1,Art,Art,5,Room 9,Daily,13:00,13:50,",
          "“Daily” isn't a list of days, such as Mon Wed Fri.",
        ],
        [
          "A-1,Art,Art,5,Room 9,Tue,1:00 PM,1:50 PM,",
          "The times “1:00 PM–1:50 PM” need to look like 08:00 and 08:50, the end after the start.",
        ],
        [
          "A-1,Art,Art,5,Room 9,Tue,13:00,13:50,nobody@example.com",
          "No teacher in school-os has the email nobody@example.com. Import staff first.",
        ],
      ],
    ],
    [
      "Staff",
      "staff_id,given_name,family_name,email,title",
      [
        ["S-1,,Haddad,a@example.com,", "The “First name” column is empty."],
        [",Tahani,Haddad,b@example.com,", "The “Staff ID from your old system” column is empty."],
      ],
    ],
    [
      "Grades",
      "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment",
      [
        [
          "section-none,G-1,w1,Recitation,Homework,10,2026-12-07,9,",
          "No class has the ID “section-none”. Import classes first.",
        ],
        [
          "section-24,G-1,w1,Recitation,Homework,ten,2026-12-07,9,",
          "Points “ten” must be a number above 0.",
        ],
        [
          "section-24,G-1,w1,Recitation,Homework,10,12/7/2026,9,",
          "The date “12/7/2026” needs to look like 2026-12-10.",
        ],
        [
          "section-24,G-1,w1,Recitation,Homework,10,2025-12-07,9,",
          "2025-12-07 isn't in this school year.",
        ],
      ],
    ],
  ])("names each %s row by its line, with what to change", async (kind, header, bad) => {
    const school = fakeSchool(DEMO.principal);
    if (kind === "Grades")
      await school.client.imports.commit({
        csv: [COLUMNS.join(","), "G-1,Jumana,Salem,4,Huda,Salem,huda.s@example.com,"].join("\n"),
        decisions: {},
      });
    await renderApp("/import", school);
    await click(await findButton(kind));
    await upload(header, ["", ...bad.map(([row]) => row!)]);
    await findText(`${bad.length} rows won't import`);
    const lines = [...document.querySelectorAll("main li")]
      .map((li) => li.textContent)
      .filter((text) => /^Line \d/.test(text));
    expect(lines).toEqual(bad.map(([, why], i) => `Line ${i + 3}${why}`));
    expect(
      (await findButton("Import", document.querySelector("main")!)).hasAttribute("disabled"),
    ).toBe(true);
  });
});
