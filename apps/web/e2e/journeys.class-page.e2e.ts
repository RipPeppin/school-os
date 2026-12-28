import { expect, type Page } from "@playwright/test";

import {
  CLASS_LIST,
  csv,
  family,
  GRADES,
  importAll,
  importClassWithTeacher,
  STUDENTS,
} from "./import-files.ts";
import { open, test, toast } from "./people.ts";

// The class page for families (issue 799), from Classes, the way a student and a parent get there.
// student-demo-10's World History has missing work and a teacher's comment in the seeded school.

async function readClass(page: Page, who: { child?: string; size: "computer" | "phone" }) {
  if (who.size === "phone") await page.setViewportSize({ width: 360, height: 700 });
  await open(page, "/classes");
  const main = page.getByRole("main");
  if (who.child) await main.getByRole("button", { name: new RegExp(who.child) }).click();
  await main.getByRole("link", { name: /World History/ }).click();

  await expect(main.getByRole("heading", { level: 1, name: "World History" })).toBeVisible();
  await expect(main.getByRole("region", { name: "Grade", exact: true })).toContainText(
    /[A-F][+-]?.*%/,
  );
  await expect(main.getByRole("heading", { level: 2 })).toHaveText([
    "Still to turn in",
    "Due next",
    "Grade over time",
    "Scores",
    "About this class",
  ]);
  const missing = main.getByRole("region", { name: "Still to turn in" });
  await expect(missing.getByText("Missing", { exact: true })).toBeVisible();
  await expect(missing).toContainText("was due");
  await expect(missing).toContainText(
    who.child ? "It can still be turned in." : "You can still turn this in.",
  );
  const scores = main.getByRole("region", { name: "Scores" });
  await expect(scores.getByText("Excellent work!").first()).toBeVisible();
  // Each comment is signed by the person who wrote it.
  await expect(scores.getByText(/^\S+ .+: Excellent work!$/).first()).toBeVisible();
  // Nobody in a family can start a message yet (issue 650).
  await expect(main.getByText("Message teacher")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const classPage = page.url();

  // Each row opens that piece of work.
  await missing.getByRole("link", { name: /Trade routes/ }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Trade routes" })).toBeVisible();
  await page.goBack();
  await scores.getByRole("link", { name: /Ancient civilizations Test/ }).click();
  await expect(
    main.getByRole("heading", { level: 1, name: "Ancient civilizations" }),
  ).toBeVisible();
  await page.goBack();

  // How the grade came about is a page of its own, with the same grade (issue 801).
  const grade = main.getByRole("region", { name: "Grade", exact: true });
  const shown = await grade.innerText();
  await main.getByRole("link", { name: /How the grade is worked out/ }).click();
  await expect(
    main.getByRole("heading", { level: 1, name: "How the grade is worked out" }),
  ).toBeVisible();
  expect(await grade.innerText()).toBe(shown);
  const counts = main.getByRole("region", { name: "What counts" });
  await expect(counts.getByText(/^\d+(\.\d)?% of the grade/)).toHaveCount(3);
  await expect(
    counts.getByText(/Trade routes.* is missing, so it counts as 0 out of/),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Its path leads to the class, and to the list of the same child's classes.
  const list = who.child ? /\/classes\?student=student-demo-10$/ : /\/classes$/;
  await main.getByRole("link", { name: "Classes" }).click();
  await expect(page).toHaveURL(list);
  await page.goBack();
  await main.getByRole("link", { name: "World History" }).click();
  await expect(page).toHaveURL(classPage);

  const about = main.getByRole("region", { name: "About this class" });
  await about.getByRole("link", { name: /Units and syllabus/ }).click();
  await expect(main.getByRole("heading", { level: 2, name: "World History" })).toBeVisible();
  await page.goBack();
  if (who.child) await expect(about.getByRole("link", { name: /Discussions/ })).toHaveCount(0);
  else {
    await about.getByRole("link", { name: /Discussions/ }).click();
    await expect(page).toHaveURL(/\/discussions\?class=section-55/);
    await page.goBack();
  }
  await expect(page).toHaveURL(classPage);

  // What raises the grade, then the grade over the quarter (issue 800).
  await expect(missing).toContainText("Start here to raise this grade.");
  await expect(
    main.getByRole("img", { name: "Grade in World History over the quarter" }),
  ).toBeVisible();

  // The path leads back to Classes, to the same child.
  await main.getByRole("link", { name: "Classes" }).click();
  await expect(page).toHaveURL(who.child ? /\/classes\?student=student-demo-10$/ : /\/classes$/);
}

for (const size of ["computer", "phone"] as const) {
  test(`a student opens one class page and everything on it (${size}, issue 799)`, async ({
    as,
  }) => {
    await readClass(await as("student-demo-10", { phone: size === "phone" }), { size });
  });

  test(`a parent opens their child's class page (${size}, issue 799)`, async ({ as }) => {
    const page = await as("guardian-demo-1", { phone: size === "phone", refused: 404 });
    await readClass(page, { child: "Layla", size });
  });
}

test("a class the student isn't in looks like no class at all (issue 799)", async ({ as }) => {
  const page = await as("student-demo-10", { refused: 404 });
  await open(page, "/classes/section-36/student/student-demo-10");
  await expect(page.getByRole("heading", { name: "Class not found" })).toBeVisible();
});

test("a grade that moved says so on the class page (issue 799)", async ({ as }) => {
  const page = await as("student-demo-7");
  await open(page, "/classes");
  await page
    .getByRole("main")
    .getByRole("link", { name: /English 7/ })
    .click();
  await expect(page.getByRole("region", { name: "Grade", exact: true })).toContainText(
    /Up \d+ points in two weeks/,
  );
});

test("a teacher opens how a grade is worked out from the gradebook, and the parent reads the same page @staffing", async ({
  as,
}) => {
  test.setTimeout(180_000);
  const f = family();
  const office = await as("staff-office");
  const { fileId, sectionId, teacherId } = await importClassWithTeacher(
    office,
    await as("staff-principal"),
  );
  await importAll(
    office,
    "Students and families",
    csv(STUDENTS, `${f.id(1)},Layth,${f.name},7,Rima,${f.name},${f.email("rima")},${f.phone}`),
    1,
  );
  await importAll(office, "Class lists", csv(CLASS_LIST, `${fileId},${f.id(1)}`));
  const principal = await as("staff-principal");
  await open(principal, "/import");
  const score = (n: number, title: string, category: string, points: number) =>
    `${fileId},${f.id(1)},${f.id(`A${n}`)},${title},${category},10,2026-12-01,${points},`;
  await importAll(
    principal,
    "Grades",
    csv(
      GRADES,
      score(1, "Sketch", "Homework", 10),
      score(2, "Collage", "Homework", 4),
      score(3, "Mosaic", "Tests", 12),
    ),
  );
  const teacher = await as(teacherId);
  const recipients: {
    section: { id: string };
    students: { student: { id: string }; guardians: { id: string }[] }[];
  }[] = await (await teacher.request.get("/api/me/recipients")).json();
  const layth = recipients.find((c) => c.section.id === sectionId)?.students[0];
  const parent = await as(layth?.guardians[0]?.id ?? "no parent");

  // The teacher drops the lowest homework score, then asks where the average comes from.
  await open(teacher, `/classes/${sectionId}/grades`);
  await teacher.getByRole("button", { name: "Grading rules" }).click();
  const rules = teacher.getByRole("dialog", { name: "Grading rules" });
  await rules.getByRole("listitem").nth(0).getByLabel("Lowest dropped").fill("1");
  await rules.getByRole("button", { name: "Save rules" }).click();
  await expect(toast(teacher, "Grading rules saved")).toBeVisible();
  // Homework 10/10 and Tests 12/10 without Quizzes: (30 + 48) / 70.
  const average = teacher.getByRole("link", { name: /^111\.4%, how the average of Layth/ });
  await average.click();

  const explains = async (page: Page) => {
    await expect(
      page.getByRole("heading", { level: 1, name: "How the grade is worked out" }),
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "Grade", exact: true })).toContainText("111.4%");
    const part = (name: string) =>
      page
        .getByRole("region", { name: "What counts" })
        .getByRole("listitem")
        .filter({ has: page.getByText(name, { exact: true }) });
    await expect(part("Homework")).toContainText(
      "42.9% of the grade for now, 30% once every part has scores",
    );
    await expect(part("Homework")).toContainText("10 out of 10 points");
    await expect(part("Homework")).toContainText(
      /The lowest scores here are left out, so .*Collage.* \(4 out of 10\) doesn't count\./,
    );
    await expect(part("Quizzes")).toContainText(
      "No scores yet. Until it has some, the others count for more.",
    );
    await expect(part("Tests")).toContainText(
      /Mosaic.* has extra credit: it counts as 12 out of 10\./,
    );
  };
  await explains(teacher);
  await open(parent, `/classes?student=${layth?.student.id}`);
  await parent.getByRole("main").getByRole("listitem").getByRole("link").click();
  await parent.getByRole("link", { name: /How the grade is worked out/ }).click();
  await explains(parent);

  // A final grade the teacher types replaces it. Only staff read what the scores come to.
  await teacher.getByRole("link", { name: "Gradebook" }).click();
  const final = teacher.getByRole("textbox", { name: /^Final grade for Layth/ });
  await final.fill("95");
  const saved = teacher.waitForResponse(/setFinalGrade/);
  await final.press("Enter");
  await saved;
  await average.click();
  await expect(teacher.getByRole("region", { name: "Grade", exact: true })).toContainText("95%");
  await expect(teacher.getByText(/The scores below come to 111\.4%\./)).toBeVisible();
  await parent.reload();
  await expect(parent.getByRole("region", { name: "Grade", exact: true })).toContainText("95%");
  await expect(parent.getByText(/^The teacher gives this grade\./)).toBeVisible();
  await expect(parent.getByRole("main")).not.toContainText("111.4%");
});
