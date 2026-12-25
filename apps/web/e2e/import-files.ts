// Importing spreadsheets on the Import screen, for the journeys that bring in their own people and classes.
import { randomInt } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { open } from "./people.ts";

/** A family name, IDs, email address and phone that no other test or run uses. */
export function family() {
  const run = String(randomInt(1_000_000)).padStart(6, "0");
  return {
    name: `Journey${run}`,
    id: (n: number | string) => `J${run}-${n}`,
    email: (who: string) => `${who}.${run}@example.com`,
    // 555-0100 to 555-0199 are reserved for fiction in every area code.
    phone: `${2 + (Number(run[0]) % 8)}${run.slice(1, 3)}-555-01${run.slice(-2)}`,
  };
}

export const STUDENTS =
  "student_id,student_given_name,student_family_name,grade_level,guardian_given_name,guardian_family_name,guardian_email,guardian_phone";
export const STAFF = "staff_id,given_name,family_name,email,title";
export const CLASSES =
  "section_id,course_name,subject,grade_level,room,days,starts_at,ends_at,teacher_email";
export const CLASS_LIST = "section_id,student_id";
export const GRADES =
  "section_id,student_id,assignment_id,assignment_title,category,points_possible,due_date,score,comment";

export const csv = (...lines: string[]) => `${lines.join("\n")}\n`;

/** Presses the file box and picks a file, as a person would. */
export async function choose(page: Page, name: string, content: string | Buffer, box?: string) {
  const picker = page.waitForEvent("filechooser");
  await page.getByText(box ?? "Choose a CSV file", { exact: true }).click();
  await (await picker).setFiles({ name, mimeType: "text/csv", buffer: Buffer.from(content) });
}

export const pressImport = (page: Page) =>
  page.getByRole("button", { name: "Import", exact: true }).click();

/** The finished import's summary. */
export async function finished(page: Page, ...lines: string[]) {
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible();
  for (const line of lines) await expect(page.getByText(line, { exact: true })).toBeVisible();
}

/**
 * Imports a file that has nothing wrong in it, from `kind`'s first screen, back to that screen.
 * For the records a test needs before its own task. `students`: how many the file adds.
 */
export async function importAll(page: Page, kind: string, content: string, students = 0) {
  await page
    .getByRole("group", { name: "What to import" })
    .getByRole("button", { name: kind })
    .click();
  await choose(page, "journey.csv", content);
  if (students) {
    await page.getByRole("button", { name: "Check what will happen" }).click();
    await page.getByRole("button", { name: /^Import \d+ changes?$/ }).click();
    await finished(page, `${students} student${students === 1 ? "" : "s"} added`);
  } else await pressImport(page);
  await finished(page);
  await expect(page.getByRole("button", { name: "Download the rows left out" })).toHaveCount(0);
  await page.getByRole("button", { name: "Import another file" }).click();
}

/**
 * A class of the test's own, with a teacher of its own: the office imports both, and the principal
 * gives the teacher role. Both pages end on the Import screen or Staff permissions.
 */
export async function importClassWithTeacher(office: Page, principal: Page) {
  const f = family();
  const course = `Art ${f.name}`;
  await open(office, "/import");
  await importAll(
    office,
    "Staff",
    csv(STAFF, `${f.id("T1")},Tahani,${f.name},${f.email("tahani")},Art teacher`),
  );
  await open(principal, "/permissions");
  await principal.getByRole("button", { name: `Make Tahani ${f.name} a teacher` }).click();
  await expect(principal.getByText(`Tahani ${f.name} is now a teacher.`)).toBeVisible();
  // Not on Wednesdays, so today's registers stay as other tests expect them.
  await importAll(
    office,
    "Classes",
    csv(CLASSES, `${f.id("ART")},${course},Art,5,Room 9,Tue Thu,13:00,13:50,${f.email("tahani")}`),
  );
  // View as lists only the seeded people, so the test asks the server for the new teacher's ID.
  const sections: { id: string; courseName: string; teacherIds: string[] }[] = await (
    await office.request.get("/api/me/sections")
  ).json();
  const section = sections.find((s) => s.courseName === course);
  return {
    course,
    /** The class's ID in the imported files. */
    fileId: f.id("ART"),
    sectionId: section?.id ?? "no class",
    teacherId: section?.teacherIds[0] ?? "no teacher",
  };
}
