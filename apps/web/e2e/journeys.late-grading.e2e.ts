import { expect, type Page } from "@playwright/test";
import { z } from "zod";
import {
  CLASS_LIST,
  csv,
  family,
  importAll,
  importClassWithTeacher,
  STUDENTS,
} from "./import-files.ts";
import { open, test, toast } from "./people.ts";

async function call(page: Page, procedure: string, input: object = {}): Promise<unknown> {
  const origin = new URL(test.info().project.use.baseURL ?? "").origin;
  const response = await page.request.post(`/rpc/${procedure}`, {
    data: { json: input },
    headers: { origin },
  });
  expect(response.status(), procedure).toBe(200);
  return (await response.json()).json;
}

test("late work goes on the teacher's grading list until scored (issue 1059) @staffing", async ({
  as,
}) => {
  test.setTimeout(180_000);
  const office = await as("staff-office");
  const principal = await as("staff-principal");
  const { fileId, sectionId, teacherId } = await importClassWithTeacher(office, principal);
  const f = family();
  await importAll(
    office,
    "Students and families",
    csv(STUDENTS, `${f.id(1)},Layth,${f.name},7,Rima,${f.name},${f.email("rima")},${f.phone}`),
    1,
  );
  await importAll(office, "Class lists", csv(CLASS_LIST, `${fileId},${f.id(1)}`));
  const teacher = await as(teacherId);
  const classWork = () => call(teacher, "assignments/list", { sectionId });
  const sections = z.array(
    z.object({
      section: z.object({ id: z.string() }),
      students: z.array(z.object({ student: z.object({ id: z.string() }) })),
    }),
  );
  const [member] =
    sections
      .parse(await (await teacher.request.get("/api/me/recipients")).json())
      .find((entry) => entry.section.id === sectionId)?.students ?? [];
  if (!member) throw new Error("The grading class has no student");
  const student = await as(member.student.id);
  const { categories } = z
    .object({ categories: z.array(z.object({ id: z.string() })) })
    .parse(await classWork());
  const [category] = categories;
  if (!category) throw new Error("The grading class has no category");
  const title = "Late drawing";
  const { lineItem } = z.object({ lineItem: z.object({ id: z.string() }) }).parse(
    await call(teacher, "assignments/save", {
      sectionId,
      categoryId: category.id,
      title,
      kind: "homework",
      dueAt: "2026-12-08T15:00:00",
      description: "",
      pointsPossible: 10,
      submission: "online",
      attachments: [],
    }),
  );
  await call(teacher, "assignments/setPosted", { assignmentId: lineItem.id, posted: true });

  await open(student, `/work/${lineItem.id}`);
  await student.getByRole("textbox", { name: "Your answer" }).fill("My drawing uses two colours.");
  await student.getByRole("button", { name: "Turn in", exact: true }).click();
  await expect(toast(student, "Turned in")).toBeVisible();

  await open(teacher, "/");
  const need = teacher.getByRole("link", { name: /1 piece of work to grade/ });
  await expect(need).toContainText(title);
  expect(await classWork()).toMatchObject({ assignments: [{ waiting: 1 }] });
  await need.click();
  await expect(teacher.getByRole("main").getByRole("heading", { name: title })).toBeVisible();
  await open(teacher, `/classes/${sectionId}/assignments`);
  await expect(teacher.getByRole("listitem").filter({ hasText: title })).toContainText("1 of 1");
  await open(teacher, `/classes/${sectionId}/grades`);
  const cell = teacher.getByRole("textbox", { name: `Layth ${f.name}, ${title}`, exact: true });
  await expect(cell).toHaveAccessibleDescription("Turned in, waiting for a grade");
  await cell.fill("8");
  await cell.press("Tab");
  await expect.poll(async () => await call(teacher, "assignments/toGrade")).toEqual([]);
  expect(await classWork()).toMatchObject({ assignments: [{ waiting: 0 }] });
  await open(teacher, "/");
  await expect(need).toHaveCount(0);
});
