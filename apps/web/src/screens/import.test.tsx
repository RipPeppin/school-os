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
  findField,
  findText,
  queryText,
  renderApp,
  type,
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
    await findText("Missing students can't be checked");

    // Changing a decision throws the checked plan away, so the import can't run on a stale one.
    await click(groups()[0]!.querySelectorAll("button")[1]!);
    expect(buttons(/^Import \d+ changes?$/)).toHaveLength(0);
    expect(queryText("Missing students can't be checked")).toBe(false);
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
    await findText("This file looks incomplete");
    await fakeSchool(DEMO.principal).client.imports.commit({
      csv: [header, `OTHER-1,Nabil,Sabbagh,3,${parent}`].join("\n"),
      decisions: {},
    });

    await click(await findButton("Check what will happen"));
    await findText("Decide 1 more to import.");
    // Nobody is compared with the file until the question is answered.
    expect(queryText("This file looks incomplete")).toBe(false);
    expect(queryText("Nothing to import")).toBe(false);
    expect(buttons(/^Import( \d+ changes?)?$/, document.querySelector("main")!)).toHaveLength(0);
    // The answer stays on the page, and the next check has something to do.
    await click(await findButton("Same student"));
    expect((await findButton("Same student")).getAttribute("aria-pressed")).toBe("true");
    // Who is missing depends on the answer, so the first check's result doesn't come back.
    expect(queryText("This file looks incomplete")).toBe(false);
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

describeServer("students missing from a file", () => {
  const SAVE = "Save last day for selected students";

  const box = (name: string) =>
    waitFor(() => {
      const label = [...document.querySelectorAll("label")].find((l) => l.textContent === name);
      return label && document.getElementById(label.htmlFor);
    }, `the box for ${name}`);

  /** The page with two missing students ticked and a last day typed. Each test has its own grade: they share one school. */
  async function open(family: string, grade: number) {
    const school = fakeSchool(DEMO.office);
    const header = COLUMNS.join(",");
    const all = Array.from(
      { length: 12 },
      (_, n) => `${family}-${n},Missing${n},${family},${grade},,,,`,
    );
    await school.client.imports.commit({ csv: [header, ...all].join("\n"), decisions: {} });
    const { rosterReview } = await school.client.imports.preview({
      csv: [header, ...all.slice(2)].join("\n"),
    });
    const ids = (rosterReview?.kind === "missing" ? rosterReview.students : []).flatMap((s) =>
      s.familyName === family ? [s.id] : [],
    );
    await renderApp("/import", school);
    await upload(header, all.slice(2));
    for (const n of [0, 1]) await click(await box(`Missing${n} ${family} (Grade ${grade})`));
    await type(await findField("Last day at school"), "2026-12-08");
    await findText("2 students are off class lists and attendance.");
    const lastDays = async () => {
      const students = await school.client.students.list({});
      return ids.map((id) => students.find((s) => s.id === id)?.lastDay ?? null);
    };
    return { school, ids, lastDays };
  }

  it("marks nobody when someone else changed one of them since", async () => {
    const { ids, lastDays } = await open("Halabi", 12);
    await fakeSchool(DEMO.principal).client.students.setLeaving({
      studentId: ids[1]!,
      lastDay: "2026-12-20",
    });
    await click(await findButton(SAVE));
    await findText("Nothing was saved: someone changed one of these students since.");
    expect(await lastDays()).toEqual([null, "2026-12-20"]);
  });

  it("saves once when pressed twice at once, and keeps Undo", async () => {
    const { lastDays } = await open("Tamimi", 10);
    const save = await findButton(SAVE);
    // The second press lands before the button can turn itself off.
    save.click();
    await click(save);
    await findText("Last day saved for 2 students");
    await click(await findButton("Undo"));
    await findText("Undone for 2 students");
    expect(await lastDays()).toEqual([null, null]);
  });

  it("sends a save with no answer again without doing it twice, then undoes it for all", async () => {
    const { school, lastDays } = await open("Barakat", 11);
    school.network.lost = "students/setLeavingGroup";
    await click(await findButton(SAVE));
    await findText("Couldn't confirm the save");
    // Nothing can be changed until it is settled.
    expect((await findField("Last day at school")).hasAttribute("disabled")).toBe(true);
    school.network.lost = undefined;
    // Another page would drop the answer and its Undo, so it asks first.
    [...document.querySelectorAll("a")].find((a) => a.textContent?.trim() === "Lunch")?.click();
    await findText("Leave before the save is confirmed?");
    await click(await findButton("Stay"));
    // Saved after all, so the next check no longer names them: they stay until it is settled.
    // The page lets go of this button a moment after it shows the message above.
    const check = () => buttons("Check what will happen").find((b) => !b.hasAttribute("disabled"));
    await click(await waitFor(check, "the check button to be enabled"));
    await findText("What the import will do");
    await box("Missing0 Barakat (Grade 11)");
    await click(await findButton("Check again"));
    await findText("Last day saved for 2 students");
    expect(await lastDays()).toEqual(["2026-12-08", "2026-12-08"]);
    // A lost answer to Undo is sent again too.
    school.network.lost = "students/undoLeavingGroup";
    await click(await findButton("Undo"));
    await findText("Couldn't confirm the undo.");
    school.network.lost = undefined;
    await click(await findButton("Undo"));
    await findText("Undone for 2 students");
    expect(queryText("Changed again since")).toBe(false);
    await box("Missing0 Barakat (Grade 11)");
    await box("Missing1 Barakat (Grade 11)");
    expect(await lastDays()).toEqual([null, null]);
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
