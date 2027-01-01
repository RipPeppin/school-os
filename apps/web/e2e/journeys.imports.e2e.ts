import { readFile } from "node:fs/promises";

import { expect, type Page } from "@playwright/test";
import { holdSave } from "./hold-save.ts";
import {
  choose,
  CLASS_LIST,
  CLASSES,
  csv,
  family,
  finished,
  GRADES,
  importAll,
  pressImport,
  STAFF,
  STUDENTS,
} from "./import-files.ts";
import { open, test } from "./people.ts";

// Bringing a school's records in from spreadsheets and Google Classroom (issue 595). Each test imports its
// own people under a family name of its own, and only Sheikh Idris's Qur'an classes, which no other test
// opens, gain students or work. The fake school's today is Dec 9.
test.describe.configure({ timeout: 180_000 });

/** The "What the import will do" row for a record: how many it adds, updates and leaves as is. */
const plan = (page: Page, record: string) =>
  page
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: record, exact: true }) })
    .getByRole("cell");

/** Downloads the rows left out: the person's own rows, each with its reason in a last column. */
async function rowsLeftOut(page: Page, name: string) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download the rows left out" }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe(`skipped-${name}`);
  return readFile(await file.path(), "utf8");
}

test("the office imports students, a teacher, a class and its list, and fixes each row that is refused @staffing", async ({
  as,
}) => {
  const f = family();
  const office = await as("staff-office");
  const kinds = office.getByRole("group", { name: "What to import" });
  const main = office.getByRole("main");
  await open(office, "/");
  await office.getByRole("link", { name: "Import", exact: true }).click();
  // Grades and Google Classroom are for the principal.
  await expect(kinds.getByRole("button")).toHaveText([
    "Students and families",
    "Staff",
    "Classes",
    "Class lists",
  ]);

  // Files that can't be read: the screen says why, and another file can be chosen straight away.
  await choose(office, "old-excel.csv", Buffer.from(`${STUDENTS}\n1,José`, "latin1"));
  await expect(main.getByText(/^This file isn't saved as UTF-8/)).toBeVisible();
  await choose(office, "empty.csv", "");
  await expect(main.getByText("This file can't be imported")).toBeVisible();
  await expect(main.getByText("The file is empty.")).toBeVisible();
  await office.getByRole("button", { name: "Choose another file" }).click();

  // The old system's own column names: the office says which column holds what.
  const header = "Number,First,Last,Year,Parent first,Parent last,Parent email,Parent phone";
  const kareem = `${f.id(4)},Kareem,${f.name},14,Nuha,Other${f.name},${f.email("nuha")},`;
  const file = csv(
    header,
    `${f.id(1)},Jumana,${f.name},5,Huda,${f.name},${f.email("huda")},${f.phone}`,
    `${f.id(2)},Safwan,${f.name},3,Huda,${f.name},${f.email("huda").toUpperCase()},`,
    `${f.id(3)},Lubna,${f.name},5,Waleed,${f.name},${f.email("waleed")},`,
    kareem,
  );
  await choose(office, "students.csv", file);
  const next = office.getByRole("button", { name: "Continue" });
  await expect(next).toBeDisabled();
  for (const [field, column] of [
    ["Student ID from your old system (optional)", "Number"],
    ["Student's first name", "First"],
    ["Student's family name", "Last"],
    ["Grade", "Year"],
    ["Parent's first name", "Parent first"],
    ["Parent's family name", "Parent last"],
    ["Parent's email", "Parent email"],
    ["Parent's phone", "Parent phone"],
  ] satisfies [string, string][]) {
    await office.getByRole("combobox", { name: field, exact: true }).click();
    await office.getByRole("option", { name: column, exact: true }).click();
  }
  await next.click();

  // The review: two families, one row that can't import, and one question nobody answers for them.
  await expect(
    main.getByText("3 rows are ready to import in 2 families.", { exact: true }),
  ).toBeVisible();
  await expect(main.getByRole("heading", { name: "1 row won't import" })).toBeVisible();
  await expect(
    main.getByRole("listitem").filter({ hasText: "Grade “14” isn't K or 1 to 12." }),
  ).toContainText("Line 5");
  await expect(
    // Marks around the name keep its direction in Arabic text.
    main.getByText(new RegExp(`^Two .?${f.name}.? families share no email or phone`)),
  ).toBeVisible();
  const check = office.getByRole("button", { name: "Check what will happen" });
  await expect(check).toBeDisabled();
  await office.getByRole("button", { name: "Separate families" }).click();
  await check.click();
  await expect(plan(office, "Students")).toHaveText(["3", "0", "0"]);
  await expect(plan(office, "Parents")).toHaveText(["2", "0", "0"]);
  await office.getByRole("button", { name: "Import 7 changes" }).click();
  await finished(
    office,
    "3 students added",
    "2 parents added",
    "2 families added",
    "1 row left out (line 5)",
  );

  // The office corrects the row in the file it downloads. The columns are known now, so no matching.
  const wrong = await rowsLeftOut(office, "students.csv");
  expect(wrong).toBe(csv(`${header},problem`, `${kareem},Grade “14” isn't K or 1 to 12.`));
  await office.getByRole("button", { name: "Import another file" }).click();
  await choose(office, "fixed.csv", wrong.replace(",14,", ",4,"));
  await expect(
    main.getByText("1 row is ready to import in 1 family.", { exact: true }),
  ).toBeVisible();
  await check.click();
  await office.getByRole("button", { name: "Import 3 changes" }).click();
  await finished(office, "1 student added");
  await office.getByRole("button", { name: "Import another file" }).click();

  // The first file again adds nobody twice.
  await choose(office, "students.csv", file);
  await check.click();
  await expect(plan(office, "Students")).toHaveText(["0", "0", "3"]);
  const importNothing = office.getByRole("button", { name: "Import", exact: true });
  const nothing = main.getByRole("status").filter({ hasText: "Nothing to import" });
  await expect(importNothing).toBeDisabled();
  await expect(nothing).toBeVisible();
  await office.getByRole("button", { name: "Choose another file" }).click();

  // Waleed is Jumana's parent too, and both are here: the check names the pair before he can see her records.
  const link = csv(header, `${f.id(1)},Jumana,${f.name},5,Waleed,${f.name},${f.email("waleed")},`);
  await choose(office, "links.csv", link);
  await office.getByRole("button", { name: "Add anyway" }).click();
  await check.click();
  await expect(plan(office, "Students")).toHaveText(["0", "0", "1"]);
  await expect(plan(office, "Parent links")).toHaveText(["1", "0", "0"]);
  await expect(
    main.getByText(
      /^Line 2: .?Waleed .+, as a parent of .?Jumana \S+ · this parent will be able to see/,
    ),
  ).toBeVisible();
  await office.getByRole("button", { name: "Import 1 change" }).click();
  await finished(office, "1 link added between a parent and a child already here");
  await office.getByRole("button", { name: "Import another file" }).click();
  await choose(office, "links.csv", link);
  await check.click();
  await expect(importNothing).toBeDisabled();
  await expect(nothing).toBeVisible();
  await office.getByRole("button", { name: "Choose another file" }).click();

  // Staff: a wrong address is left out, the new teacher is added.
  await kinds.getByRole("button", { name: "Staff" }).click();
  await choose(
    office,
    "staff.csv",
    csv(
      STAFF,
      `${f.id("T1")},Tahani,${f.name},${f.email("tahani")},Art teacher`,
      `${f.id("T2")},Anwar,${f.name},anwar at example,Art teacher`,
    ),
  );
  await expect(plan(office, "Staff")).toHaveText(["1", "0", "0"]);
  await expect(
    main.getByText("The email “anwar at example” doesn't look right.", { exact: true }),
  ).toBeVisible();
  await pressImport(office);
  await finished(office, "Added: 1", "Left out: 1");

  // Her class waits until the principal makes her a teacher.
  await kinds.getByRole("button", { name: "Classes" }).click();
  const course = `Art ${f.name}`;
  // Not on Wednesdays, so today's registers stay as other tests expect them.
  const classes = csv(
    CLASSES,
    `${f.id("ART")},${course},Art,5,Room 9,Tue Thu,13:00,13:50,${f.email("tahani")}`,
  );
  await choose(office, "classes.csv", classes);
  await expect(
    main.getByText(
      `${f.email("tahani")} isn't a teacher in school-os yet. The principal gives the teacher role on the Staff permissions page.`,
      { exact: true },
    ),
  ).toBeVisible();
  await expect(office.getByRole("button", { name: "Import", exact: true })).toBeDisabled();

  const principal = await as("staff-principal");
  await open(principal, "/permissions");
  await principal.getByRole("button", { name: `Make Tahani ${f.name} a teacher` }).click();
  await expect(principal.getByText(`Tahani ${f.name} is now a teacher.`)).toBeVisible();

  await office.getByRole("button", { name: "Choose another file" }).click();
  await choose(office, "classes.csv", classes);
  await expect(plan(office, "Classes")).toHaveText(["1", "0", "0"]);
  await pressImport(office);
  await finished(office, "Added: 1", "Left out: 0");

  // The new teacher finds her class, with nobody in it yet. (View as lists only the seeded people, so
  // the test asks the server for her ID.)
  const sections: { courseName: string; teacherIds: string[] }[] = await (
    await office.request.get("/api/me/sections")
  ).json();
  const teacher = await as(
    sections.find((s) => s.courseName === course)?.teacherIds[0] ?? "no teacher",
  );
  const hers = teacher.getByRole("main");
  await open(teacher, "/classes");
  await hers.getByRole("link", { name: course, exact: true }).click();
  await hers.getByRole("link", { name: "People", exact: true }).click();
  await expect(hers.getByText("No students yet")).toBeVisible();

  // The class list: a student number nobody has is left out, the others are in the class.
  await kinds.getByRole("button", { name: "Class lists" }).click();
  await choose(
    office,
    "class-list.csv",
    csv(
      CLASS_LIST,
      `${f.id("ART")},${f.id(1)}`,
      `${f.id("ART")},${f.id(3)}`,
      `${f.id("ART")},${f.id(99)}`,
    ),
  );
  await expect(plan(office, "Class places")).toHaveText(["2", "0", "0"]);
  await expect(
    main.getByText(`No student has the ID “${f.id(99)}”. Import students first.`, { exact: true }),
  ).toBeVisible();
  await pressImport(office);
  await finished(office, "Added: 2", "Left out: 1");

  await teacher.reload();
  await expect(hers.getByText("2 students", { exact: true })).toBeVisible();
  await expect(hers.getByRole("row", { name: new RegExp(`${f.name} Jumana$`) })).toBeVisible();
  await expect(hers.getByRole("row", { name: new RegExp(`${f.name} Lubna$`) })).toBeVisible();
});

test("the office imports a child listed once per parent as one student, and answers when the rows disagree", async ({
  as,
}) => {
  const f = family();
  const office = await as("staff-office");
  const main = office.getByRole("main");
  await open(office, "/import");
  const row = (id: string, child: string, who: string) =>
    `${id},${child},${f.name},5,${who},${who}${f.name},${f.email(who.toLowerCase())},`;
  const number = f.phone.replaceAll("-", "");
  const file = csv(
    STUDENTS,
    row(f.id(1), "Noor", "Hala"),
    row(f.id(1), "Noor", "Tariq"),
    row(number, "Amal", "Dina"),
    row(number, "Amaal", "Samir"),
    row("", "Adam", "Aya"),
    row("", "Adam", "Zaki"),
  );
  await choose(office, "parents.csv", file);
  await expect(
    main.getByText("6 rows are ready to import in 6 families.", { exact: true }),
  ).toBeVisible();

  // Noor's rows agree, so nothing is asked about her. Each question says which parent is on which row.
  const question = (text: RegExp) => main.getByRole("listitem").filter({ hasText: text });
  const sameId = question(/^These rows have the same student ID/);
  const sameName = question(
    /^These rows have the same student name and grade, but not all have a student ID/,
  );
  await expect(main.getByRole("group", { name: "Decision" })).toHaveCount(2);
  await expect(sameId.getByRole("group")).toHaveAccessibleName(
    /^Decision about .?Amal .+ · Amaal /,
  );
  await expect(sameName.getByRole("group")).toHaveAccessibleName(/^Decision about .?Adam /);
  // A long student number stays as the file has it: it isn't a phone number.
  await expect(sameId).toContainText(new RegExp(`the same student ID, .?${number}.?,`));
  await expect(sameId).toContainText(
    new RegExp(`Line 5: .?Samir Samir${f.name}.?, as a parent of .?Amaal ${f.name} \\(Grade 5\\)`),
  );
  await expect(sameId.getByRole("button")).toHaveText(["Same student", "Leave out for now"]);
  await sameId.getByRole("button", { name: "Leave out for now" }).click();
  await sameName.getByRole("button", { name: "Add anyway" }).click();
  const check = office.getByRole("button", { name: "Check what will happen" });
  await check.click();
  await expect(plan(office, "Students")).toHaveText(["3", "0", "0"]);
  // The question stays, so the office can change its mind.
  await sameId.getByRole("button", { name: "Same student" }).click();
  await check.click();
  // Noor, Amaal and two children called Adam.
  await expect(plan(office, "Students")).toHaveText(["4", "0", "0"]);
  await expect(plan(office, "Parents")).toHaveText(["6", "0", "0"]);
  await office.getByRole("button", { name: "Import 16 changes" }).click();
  await finished(office, "4 students added", "6 parents added", "6 families added");

  // The same file again asks nothing and changes nothing.
  await office.getByRole("button", { name: "Import another file" }).click();
  await choose(office, "parents.csv", file);
  await check.click();
  await expect(plan(office, "Students")).toHaveText(["0", "0", "4"]);
  await expect(main.getByRole("status").filter({ hasText: "Nothing to import" })).toBeVisible();
});

test("the principal imports grades: a wrong category and score are fixed, the teacher's change is kept, the family sees them", async ({
  as,
}) => {
  const f = family();
  const section = "section-24"; // Qur'an 4, Sheikh Idris Diallo
  const title = `Recitation ${f.name}`;
  const principal = await as("staff-principal");
  const main = principal.getByRole("main");
  await open(principal, "/import");
  await importAll(
    principal,
    "Students and families",
    csv(
      STUDENTS,
      `${f.id(1)},Jumana,${f.name},4,Huda,${f.name},${f.email("huda")},`,
      `${f.id(2)},Safwan,${f.name},4,Huda,${f.name},${f.email("huda")},`,
    ),
    2,
  );
  await importAll(
    principal,
    "Class lists",
    csv(CLASS_LIST, `${section},${f.id(1)}`, `${section},${f.id(2)}`),
  );

  // Two of the three rows are wrong; the good one still imports.
  const kinds = principal.getByRole("group", { name: "What to import" });
  await kinds.getByRole("button", { name: "Grades" }).click();
  const row = (student: number, work: string, category: string, score: string) =>
    `${section},${f.id(student)},${work},${title} ${work},${category},20,2026-12-07,${score},`;
  const file = csv(
    GRADES,
    row(1, "one", "Homework", "18"),
    row(2, "one", "Homework", "A+"),
    row(2, "two", "Exams", "15"),
  );
  await choose(principal, "grades.csv", file);
  await expect(plan(principal, "Assignments")).toHaveText(["1", "0", "0"]);
  await expect(plan(principal, "Grades")).toHaveText(["1", "0", "0"]);
  await expect(main.getByText("The score “A+” isn't a number.", { exact: true })).toBeVisible();
  await expect(main.getByText(/^This class has no “Exams” category\./)).toBeVisible();
  await pressImport(principal);
  await finished(principal, "Added: 2", "Left out: 2");

  const wrong = await rowsLeftOut(principal, "grades.csv");
  await principal.getByRole("button", { name: "Import another file" }).click();
  await choose(principal, "fixed.csv", wrong.replace("A+", "17").replace("Exams", "Assessments"));
  await expect(plan(principal, "Grades")).toHaveText(["2", "0", "0"]);
  await pressImport(principal);
  await finished(principal, "Added: 3", "Left out: 0");
  await principal.getByRole("button", { name: "Import another file" }).click();

  // The class's teacher sees the scores and where they came from, and corrects one.
  const teacher = await as("staff-quran");
  await open(teacher, "/classes");
  await teacher.getByRole("main").getByRole("link", { name: "Qur'an 4", exact: true }).click();
  await teacher
    .getByRole("navigation", { name: "Qur'an 4 pages" })
    .getByRole("link", { name: "Gradebook" })
    .click();
  const score = (student: string, work: string) =>
    teacher.getByRole("textbox", {
      name: `${student} ${f.name}, ${title} ${work}`,
      exact: true,
    });
  await expect(score("Safwan", "one")).toHaveValue("17");
  await expect(score("Safwan", "two")).toHaveValue("15");
  await expect(score("Jumana", "one")).toHaveValue("18");
  await expect(score("Jumana", "one")).toHaveAccessibleDescription(/Import: CSV/);
  await score("Jumana", "one").fill("19");
  await score("Jumana", "one").press("Enter");
  // The average comes from the server, so the score is saved.
  await expect(teacher.getByRole("row").filter({ has: score("Jumana", "one") })).toContainText(
    "95%",
  );

  // The first file again: the preview says his score stays, and there is nothing to import.
  await choose(principal, "grades.csv", file);
  await expect(main.getByText("Check 1 row before you import")).toBeVisible();
  await expect(plan(principal, "Grades")).toHaveText(["0", "0", "1"]);
  await main.getByText("Leave as is (2)").click();
  await expect(main.getByText(/· a teacher changed it here, kept/)).toBeVisible();
  await expect(principal.getByRole("button", { name: "Import", exact: true })).toBeDisabled();

  // The student and the parent see the corrected score, and neither can import.
  const recipients: {
    section: { id: string };
    students: {
      student: { id: string; givenName: string; familyName: string };
      guardians: { id: string }[];
    }[];
  }[] = await (await teacher.request.get("/api/me/recipients")).json();
  const jumana = recipients
    .find((c) => c.section.id === section)
    ?.students.find((s) => s.student.familyName === f.name && s.student.givenName === "Jumana");
  for (const id of [jumana?.student.id, jumana?.guardians[0]?.id]) {
    const person = await as(id ?? "not in the class");
    const theirs = person.getByRole("main");
    await open(person, `/classes?student=${jumana?.student.id}`);
    await theirs.getByRole("link", { name: /Qur'an 4/ }).click();
    await expect(theirs.getByRole("heading", { name: "Qur'an 4" })).toBeVisible();
    await expect(theirs.getByRole("listitem").filter({ hasText: `${title} one` })).toContainText(
      "19 / 20",
    );
    await open(person, "/import");
    await expect(theirs.getByText("Only the office and the principal can import.")).toBeVisible();
    await expect(theirs.getByText("Choose a CSV file")).toHaveCount(0);
  }
});

test("a teacher imports a Google Classroom class from its gradebook, and the principal adds the student it was missing", async ({
  as,
}) => {
  const teacher = await as("staff-quran");
  const main = teacher.getByRole("main");
  const course = "Qur'an 5";
  const gradebook = "/classes/section-29/grades";

  /** From the gradebook to the check, as either of them does it. The class is already chosen. */
  async function check(page: Page) {
    await open(page, gradebook);
    await page.getByRole("link", { name: "Import from Classroom" }).click();
    await expect(page.getByRole("combobox", { name: "Class in school-os" })).toHaveText(course);
    await page.getByRole("combobox", { name: "Google Classroom class" }).click();
    await page.getByRole("option", { name: course, exact: true }).click();
    await page.getByRole("button", { name: "Check what will happen" }).click();
  }

  // The teacher gets Google Classroom only: no spreadsheets.
  await check(teacher);
  await expect(main.getByRole("heading", { name: "Import from Google Classroom" })).toBeVisible();
  await expect(teacher.getByRole("group", { name: "What to import" })).toHaveCount(0);
  await expect(main.getByText("Choose a CSV file")).toHaveCount(0);

  // Only the office adds students, so he is told whom to ask for. He decides where new work goes.
  await expect(
    main.getByRole("heading", { name: "1 student isn't in school-os yet" }),
  ).toBeVisible();
  await expect(main.getByText("Zayd Rahman", { exact: true })).toBeVisible();
  const importNow = main.getByRole("button", { name: "Import", exact: true });
  await expect(importNow).toBeDisabled();
  const category = (page: Page) =>
    page.getByRole("combobox", { name: "Classroom category “Classroom projects” goes into" });
  await category(teacher).click();
  await teacher.getByRole("option", { name: "Assessments", exact: true }).click();
  await expect(importNow).toBeEnabled();
  await importNow.click();
  await finished(teacher);

  await open(teacher, gradebook);
  const cells = main.getByRole("textbox", { name: /, Reading log$/ });
  await expect(cells.first()).toHaveValue(/^\d+$/);
  await expect(cells.first()).toHaveAccessibleDescription(/Import: Classroom/);
  const students = await cells.count();

  // The principal's run may add him, and he arrives with his grades.
  const principal = await as("staff-principal");
  await check(principal);
  await category(principal).click();
  await principal.getByRole("option", { name: "Assessments", exact: true }).click();
  await principal
    .getByRole("group", { name: "What to do with Zayd Rahman" })
    .getByRole("button", { name: "Add to school-os" })
    .click();
  await expect(plan(principal, "Students")).toHaveText(["1", "0", "0"]);
  await pressImport(principal);
  await finished(principal);

  await open(teacher, gradebook);
  await expect(cells).toHaveCount(students + 1);
  await expect(
    main.getByRole("textbox", { name: "Zayd Rahman, Reading log", exact: true }),
  ).toHaveValue(/^\d+$/);
});

test("on an Arabic phone the office imports a family and is told which row to fix; a bookkeeper can't import", async ({
  as,
}) => {
  const f = family();
  const office = await as("staff-office", { phone: true, language: "ar" });
  const main = office.getByRole("main");
  await open(office, "/import");
  await expect(main.getByRole("heading", { name: "الاستيراد" })).toBeVisible();
  await choose(
    office,
    "طلاب.csv",
    csv(
      STUDENTS,
      `${f.id(1)},جمانة,${f.name},2,هدى,${f.name},${f.email("huda")},`,
      `${f.id(2)},,${f.name},2,هدى,${f.name},${f.email("huda")},`,
    ),
    "اختر ملف CSV",
  );
  await expect(main.getByText("صف واحد جاهز للاستيراد في عائلة واحدة.")).toBeVisible();
  await expect(main.getByRole("listitem").filter({ hasText: "اسم الطالب مفقود." })).toContainText(
    "السطر 3",
  );
  await office.getByRole("button", { name: "تحقّق مما سيحدث" }).tap();
  await office.getByRole("button", { name: "استورد 3 تغييرات" }).tap();
  await expect(main.getByRole("heading", { name: "اكتمل الاستيراد" })).toBeVisible();
  await expect(main.getByText("أُضيف طالب واحد", { exact: true })).toBeVisible();
  await expect(office.getByRole("button", { name: "نزّل الصفوف المستبعدة" })).toBeVisible();

  const billing = await as("staff-billing");
  await open(billing, "/import");
  await expect(billing.getByText("Only the office and the principal can import.")).toBeVisible();
  await expect(billing.getByText("Choose a CSV file")).toHaveCount(0);
  await expect(billing.getByRole("link", { name: "Import", exact: true })).toHaveCount(0);
});

test("the office reviews missing students before marking anyone as leaving @staffing", async ({
  as,
}) => {
  const f = family();
  const office = await as("staff-office");
  const continuing = Array.from(
    { length: 14 },
    (_, i) => `${f.id(i)},Continuing${i},${f.name},12,,,,`,
  );
  const leaving = `${f.id("leaving")},Departing,${f.name},12,,,,`;
  const anotherGrade = `${f.id("still-here")},OtherGrade,${f.name},11,,,,`;
  await open(office, "/import");
  await importAll(
    office,
    "Students and families",
    csv(STUDENTS, ...continuing, leaving, anotherGrade),
    16,
  );

  await choose(office, "too-short.csv", csv(STUDENTS, continuing[0] ?? ""));
  await expect(office.getByText("This file looks incomplete")).toBeVisible();
  await expect(office.getByRole("checkbox", { name: /Departing/ })).toHaveCount(0);
  await office.getByRole("button", { name: "Choose another file" }).click();

  // A row that can't import may be the student who seems missing, so the screen says it can't tell.
  await choose(
    office,
    "wrong-grade.csv",
    csv(STUDENTS, ...continuing, leaving.replace(",12,", ",14,")),
  );
  await expect(office.getByText("Missing students can't be checked")).toBeVisible();
  await expect(office.getByRole("checkbox", { name: /Departing/ })).toHaveCount(0);
  await office.getByRole("button", { name: "Choose another file" }).click();

  await choose(office, "grade-twelve.csv", csv(STUDENTS, ...continuing.slice(1)));
  const missing = office.getByRole("checkbox", { name: `Departing ${f.name} (Grade 12)` });
  await expect(missing).toBeVisible();
  await expect(missing).not.toBeChecked();
  await expect(office.getByRole("checkbox", { name: /OtherGrade/ })).toHaveCount(0);
  await expect(
    office.getByRole("button", { name: "Save last day for selected students" }),
  ).toHaveCount(0);
  // One press marks all of them, and says first what it does beyond this screen.
  const second = office.getByRole("checkbox", { name: `Continuing0 ${f.name} (Grade 12)` });
  await missing.check();
  await second.check();
  await office.getByLabel("Last day at school").fill("2026-12-08");
  await expect(office.getByRole("heading", { name: "What happens" })).toBeVisible();
  await expect(
    office.getByText("From Wednesday, December 9, 2 students are off class lists and attendance."),
  ).toBeVisible();
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await office.route(
    "**/rpc/students/setLeavingGroup",
    async (route) => {
      await held;
      await route.continue();
    },
    { times: 1 },
  );
  await office.getByRole("button", { name: "Save last day for selected students" }).click();
  try {
    await expect(office.getByRole("button", { name: "Choose another file" })).toBeDisabled();
    await expect(office.getByRole("button", { name: "Check what will happen" })).toBeDisabled();
    await expect(office.getByRole("button", { name: "Staff", exact: true })).toBeDisabled();
  } finally {
    release();
  }
  await expect(office.getByText("Last day saved for 2 students")).toBeFocused();
  await expect(missing).toHaveCount(0);

  // Undo brings both back to the list, and one of them is marked alone.
  await office.getByRole("button", { name: "Undo" }).click();
  await expect(office.getByText("Undone for 2 students")).toBeFocused();
  await expect(second).not.toBeChecked();
  await missing.check();
  await office.getByRole("button", { name: "Save last day for selected students" }).click();
  await expect(office.getByText("Last day saved for 1 student")).toBeFocused();
  await expect(missing).toHaveCount(0);
  await expect(second).toBeVisible();

  await office.getByRole("button", { name: "Choose another file" }).click();
  await choose(
    office,
    "grade-twelve.csv",
    csv(STUDENTS, ...continuing.slice(1), `${f.id("new")},NewStudent,${f.name},12,,,,`),
  );
  await expect(
    office.getByText(/students aren't on this list|student isn't on this list/),
  ).toBeVisible();
  await expect(missing).toHaveCount(0);
  // Nobody can be marked as leaving while the file is checked again or imported.
  const absent = office.getByRole("checkbox", { name: /Continuing0/ });
  const recheck = await holdSave(office, "imports/preview");
  await office.getByRole("button", { name: "Check what will happen" }).click();
  await expect(absent).toBeDisabled();
  recheck.release();
  await expect(office.getByText("What the import will do")).toBeVisible();
  await expect(absent).toBeEnabled();
  const importing = await holdSave(office, "imports/commit");
  await office.getByRole("button", { name: /^Import \d+ changes?$/ }).click();
  await expect(absent).toBeDisabled();
  importing.release();
  await finished(office, "1 student added");

  const principal = await as("staff-principal", { phone: true, language: "ar" });
  await open(principal, "/import");
  await choose(principal, "short.csv", csv(STUDENTS, continuing[0] ?? ""), "اختر ملف CSV");
  await expect(principal.getByText("يبدو أن هذا الملف غير مكتمل")).toBeVisible();
  await expect(principal.getByRole("checkbox", { name: /Departing/ })).toHaveCount(0);

  await principal.getByRole("button", { name: "اختر ملفًا آخر" }).click();
  await choose(
    principal,
    "grade-twelve.csv",
    csv(STUDENTS, ...continuing.slice(1), `${f.id("new")},NewStudent,${f.name},12,,,,`),
    "اختر ملف CSV",
  );
  const principalMissing = principal.getByRole("checkbox", { name: /Continuing0/ });
  await expect(principalMissing).not.toBeChecked();
  await principalMissing.check();
  await principal.getByLabel("آخر يوم في المدرسة").fill("2026-12-08");
  await principal.getByRole("button", { name: "حفظ آخر يوم للطلاب المحددين" }).click();
  await expect(principal.getByText("حُفظ آخر يوم. عدد الطلاب: 1")).toBeVisible();
  await expect(principalMissing).toHaveCount(0);

  const billing = await as("staff-billing");
  await open(billing, "/import");
  await expect(billing.getByText("Only the office and the principal can import.")).toBeVisible();
  await expect(billing.getByRole("checkbox", { name: /Departing/ })).toHaveCount(0);
});
