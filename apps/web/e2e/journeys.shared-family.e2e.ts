import { expect, type Page } from "@playwright/test";
import {
  choose,
  CLASS_LIST,
  csv,
  family,
  finished,
  importAll,
  importClassWithTeacher,
  STUDENTS,
} from "./import-files.ts";
import { open, test } from "./people.ts";

// A father joins a family for one of its two children (issue 972): a teacher's message about the
// other child is never his to read.
test.describe.configure({ timeout: 240_000 });

test("a teacher's message about a child reaches only that child's parents @staffing", async ({
  as,
}) => {
  const f = family();
  const office = await as("staff-office");
  const art = await importClassWithTeacher(office, await as("staff-principal"));
  const student = (n: number, name: string, parent: string, email: string) =>
    `${f.id(n)},${name},${f.name},5,${parent},${f.name},${email},`;
  await open(office, "/import");
  await importAll(
    office,
    "Students and families",
    csv(
      STUDENTS,
      student(1, "Sami", "Mona", f.email("mona")),
      student(2, "Lina", "Mona", f.email("mona")),
    ),
    2,
  );
  await importAll(
    office,
    "Class lists",
    csv(CLASS_LIST, `${art.fileId},${f.id(1)}`, `${art.fileId},${f.id(2)}`),
  );
  // Sami again, by student ID, with a second parent.
  await office
    .getByRole("group", { name: "What to import" })
    .getByRole("button", { name: "Students and families" })
    .click();
  await choose(office, "journey.csv", csv(STUDENTS, student(1, "Sami", "Omar", f.email("omar"))));
  await office.getByRole("button", { name: "Check what will happen" }).click();
  await office.getByRole("button", { name: /^Import \d+ changes?$/ }).click();
  await finished(office);

  const teacher = await as(art.teacherId);
  // View as lists only the seeded people, so the test asks the server for the parents' IDs.
  const classes: {
    students: { guardians: { id: string; givenName: string }[] }[];
  }[] = await (await teacher.request.get("/api/me/recipients")).json();
  const parents = classes.flatMap((c) => c.students.flatMap((s) => s.guardians));
  const idOf = (name: string) => parents.find((p) => p.givenName === name)?.id ?? `no ${name}`;
  const [mother, father] = [await as(idOf("Mona")), await as(idOf("Omar"), { refused: 404 })];

  const write = async (page: Page, child: string, listed: string[], subject: string) => {
    await open(page, "/inbox?compose=true");
    const form = page.getByRole("form", { name: "New message" });
    await form.getByRole("combobox", { name: "Class" }).click();
    await page.getByRole("option", { name: art.course }).click();
    // The list says who will get it.
    const box = form.getByRole("checkbox", { name: new RegExp(`^${child}`) });
    const names = listed.map((parent) => `${parent} ${f.name}`);
    // Parents come in no set order.
    await expect(box).toHaveAccessibleName(
      new RegExp(`Parents: (${names.join(", ")}|${names.toReversed().join(", ")})$`),
    );
    await box.check();
    await form.getByLabel("Subject").fill(subject);
    await form.getByRole("textbox", { name: "Message" }).fill(`About ${child}`);
    await form.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByRole("article").getByText(`About ${child}`)).toBeVisible();
    return new URL(page.url()).pathname + new URL(page.url()).search;
  };
  const [aboutLina, aboutSami] = [`Lina ${f.name}`, `Sami ${f.name}`];
  const lina = await write(teacher, "Lina", ["Mona"], aboutLina);
  await expect(teacher.getByRole("article")).not.toContainText("Omar");

  // Her mother reads it and answers. Omar finds nothing, even with the conversation's own link.
  await open(mother, "/inbox");
  await mother.getByRole("link", { name: aboutLina }).click();
  await mother.getByRole("textbox", { name: "Reply" }).fill("Thank you");
  await mother.getByRole("button", { name: "Send", exact: true }).click();
  await expect(mother.getByRole("article").getByText("Thank you")).toBeVisible();
  await open(father, "/inbox");
  await expect(father.getByText("Nothing here yet.")).toBeVisible();
  await open(father, lina);
  await expect(father.getByText(/^This conversation doesn't exist/)).toBeVisible();

  // A message about Sami, whose parents they both are, reaches both.
  await write(teacher, "Sami", ["Mona", "Omar"], aboutSami);
  for (const parent of ["Mona", "Omar"])
    await expect(teacher.getByRole("article")).toContainText(`${parent} ${f.name}`);
  for (const parent of [mother, father]) {
    await open(parent, "/inbox");
    await parent.getByRole("link", { name: aboutSami }).click();
    await expect(parent.getByRole("article").getByText("About Sami")).toBeVisible();
  }
});
