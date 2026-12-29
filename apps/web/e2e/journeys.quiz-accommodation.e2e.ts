import { expect, type Page } from "@playwright/test";
import { z } from "zod";
import { host } from "./host.ts";
import {
  CLASS_LIST,
  csv,
  family,
  importAll,
  importClassWithTeacher,
  STUDENTS,
} from "./import-files.ts";
import { open, test, toast } from "./people.ts";

async function call(page: Page, procedure: string, input: object): Promise<unknown> {
  const origin = new URL(test.info().project.use.baseURL ?? "").origin;
  const response = await page.request.post(`/rpc/${procedure}`, {
    data: { json: input },
    headers: { origin },
  });
  expect(response.status(), procedure).toBe(200);
  return (await response.json()).json;
}

test("a stale quiz draft points to the departed student's removed accommodation (issue 1001) @staffing", async ({
  as,
}) => {
  test.setTimeout(180_000);
  const office = await as("staff-office");
  const principal = await as("staff-principal", { refused: 400 });
  const { fileId, sectionId, teacherId } = await importClassWithTeacher(office, principal);
  const f = family();
  await importAll(
    office,
    "Students and families",
    csv(STUDENTS, `${f.id(1)},Layth,${f.name},7,Rima,${f.name},${f.email("rima")},${f.phone}`),
    1,
  );
  await importAll(office, "Class lists", csv(CLASS_LIST, `${fileId},${f.id(1)}`));
  const teacher = await as(teacherId, { refused: 400 });
  const [student] = z
    .array(z.object({ id: z.string() }))
    .parse(await call(teacher, "core/roster", { sectionId }));
  const {
    categories: [category],
  } = z
    .object({ categories: z.array(z.object({ id: z.string() })) })
    .parse(await call(teacher, "assignments/list", { sectionId }));
  if (!student || !category) throw new Error("The quiz fixture needs a student and category");
  const { lineItem } = z.object({ lineItem: z.object({ id: z.string() }) }).parse(
    await call(teacher, "assignments/save", {
      sectionId,
      categoryId: category.id,
      title: "Drawing quiz",
      kind: "quiz",
      dueAt: "2026-12-11T15:00:00",
      description: "",
      pointsPossible: 10,
      submission: "quiz",
      attachments: [],
    }),
  );
  await call(teacher, "quizzes/save", {
    assignmentId: lineItem.id,
    questions: [{ kind: "essay", id: "q1", prompt: "Which colours did you use?", points: 10 }],
    attempts: 1,
    accommodations: [{ studentId: student.id, extraAttempts: 1, extraMinutes: 0, dueAt: null }],
  });

  const path = `/classes/${sectionId}/assignments/${lineItem.id}/questions`;
  const name = `Layth ${f.name}`;
  const remove = (page: Page) =>
    page.getByRole("button", { name: `Remove accommodations for ${name}` });
  const save = (page: Page) => page.getByRole("button", { name: "Save questions" });
  const question = teacher.getByLabel("Question", { exact: true });
  await open(teacher, path);
  await expect(remove(teacher)).toBeVisible();
  await question.fill("How would you mix purple?");

  await open(principal, path);
  await expect(remove(principal)).toBeVisible();
  host(student.id, "set-leaving-date", "--on", "2026-12-09");
  await remove(principal).click();
  await save(principal).click();
  await expect(toast(principal, "Questions saved")).toBeVisible();

  await save(teacher).click();
  await teacher.getByRole("button", { name: "Save mine in place of the other version" }).click();
  await expect(
    teacher.getByText("Remove the marked accommodations, then save again."),
  ).toBeVisible();
  await expect(remove(teacher)).toHaveAccessibleDescription(/can no longer be saved/);
  await expect(question).toHaveValue("How would you mix purple?");
  await remove(teacher).click();
  await save(teacher).click();
  await expect(toast(teacher, "Questions saved")).toBeVisible();
  await open(teacher, path);
  await expect(question).toHaveValue("How would you mix purple?");
  await expect(remove(teacher)).toHaveCount(0);
});
