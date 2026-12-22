import { expect, type Page } from "@playwright/test";
import { open, test } from "./people.ts";

// Two people who may change one class's work have it open at once (issue 739). The older editor is
// told and chooses, and what one of them hid or scheduled never reaches the student through the other.
test.describe.configure({ timeout: 120_000 });

const units = "/classes/section-49/units";
const work = "/classes/section-49/assignments";
const fits = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  );

/** The next save reaches the server, but its answer never arrives: a proxy sends its own page. */
const loseReply = (page: Page, procedure: string) =>
  page.route(
    `**/rpc/${procedure}`,
    async (route) => {
      await route.fetch();
      await route.fulfill({ status: 200, body: "<html>" });
    },
    { times: 1 },
  );

test("two staff edit one unit: the older editor is told, and a hidden unit stays hidden from the student", async ({
  as,
}) => {
  const name = `Journey: two editors ${crypto.randomUUID().slice(0, 8)}`;
  const teacher = await as("staff-math", { refused: 400 });
  const principal = await as("staff-principal");
  const student = await as("student-demo-10");
  const cardOf = (page: Page, title = name) => page.getByRole("region", { name: title });
  const edit = (page: Page, title = name) =>
    cardOf(page, title).getByRole("button", { name: "Edit", exact: true }).click();
  const hide = (page: Page) => page.getByLabel("Hide this unit from students and parents");
  const save = (page: Page) => page.getByRole("button", { name: "Save unit" });
  const told = teacher.getByRole("group", { name: /This changed after you opened it/ });
  const studentSees = async (seen: boolean) => {
    await open(student, "/units");
    await student.getByRole("link", { name: /^Geometry/ }).click();
    await expect(cardOf(student, "Unit 4: Triangles and congruence")).toBeVisible();
    await expect(student.getByText(name)).toHaveCount(seen ? 1 : 0);
  };

  await open(teacher, units);
  await teacher.getByRole("button", { name: "New unit" }).click();
  await teacher.getByLabel("Unit title").fill(name);
  await save(teacher).click();
  await studentSees(true);

  // The teacher's editor is open while the principal hides the unit and adds a page.
  await edit(teacher);
  await open(principal, units);
  await edit(principal);
  await hide(principal).check();
  await principal.getByRole("button", { name: "Add to unit" }).click();
  await principal.getByRole("menuitem", { name: "Page" }).click();
  await principal.getByLabel("Page title").fill("From the principal");
  await save(principal).click();
  await expect(cardOf(principal).getByText("Hidden from students")).toBeVisible();

  await teacher.getByLabel("Unit title").fill(`${name}, typo fixed`);
  await save(teacher).press("Enter");
  await expect(told).toBeFocused();
  await expect(told).toContainText("students and parents will see this unit if you save yours");
  await expect(teacher.getByLabel("Unit title")).toHaveValue(`${name}, typo fixed`);
  await studentSees(false);

  // Theirs, by keyboard: the next stop after "save mine".
  await teacher.keyboard.press("Tab");
  await teacher.keyboard.press("Tab");
  await teacher.keyboard.press("Enter");
  await expect(told).toHaveCount(0);
  await expect(teacher.getByRole("heading", { name: "Edit unit" })).toBeFocused();
  await expect(teacher.getByLabel("Unit title")).toHaveValue(name);
  await expect(teacher.getByLabel("Page title")).toHaveValue("From the principal");
  await expect(hide(teacher)).toBeChecked();

  // Now the principal shows it while the teacher, who has Hide ticked, is still writing.
  await edit(principal);
  await hide(principal).uncheck();
  await save(principal).click();
  await expect(cardOf(principal).getByText("Hidden from students")).toHaveCount(0);
  await teacher.getByLabel("Page title").fill("From the teacher");
  await save(teacher).click();
  await expect(told).not.toContainText("will see this unit");
  await teacher.getByRole("button", { name: "Save mine in place of the other version" }).click();
  await expect(cardOf(teacher).getByText("Hidden from students")).toBeVisible();
  await expect(cardOf(teacher).getByText("From the teacher")).toBeVisible();
  await studentSees(false);

  // The teacher shows it, but the reply is lost; the principal hides it, as it was at the start.
  const unsure = teacher.getByText("We couldn't tell if this was saved.");
  await edit(teacher);
  await hide(teacher).uncheck();
  await loseReply(teacher, "units/save");
  await save(teacher).click();
  await expect(unsure).toBeVisible();
  await studentSees(true);
  const hideAgain = async () => {
    await open(principal, units);
    await edit(principal);
    await hide(principal).check();
    await save(principal).click();
    await expect(cardOf(principal).getByText("Hidden from students")).toBeVisible();
  };
  await hideAgain();
  await save(teacher).click();
  await expect(told).toContainText("students and parents will see this unit if you save yours");
  await studentSees(false);
  // The same when the lost reply is that of "save mine".
  await loseReply(teacher, "units/save");
  await teacher.getByRole("button", { name: "Save mine in place of the other version" }).click();
  await expect(unsure).toBeVisible();
  await hideAgain();
  await save(teacher).click();
  await expect(told).toBeVisible();
  await studentSees(false);
  await teacher.getByRole("button", { name: "Drop mine and load the other version" }).click();
  await expect(hide(teacher)).toBeChecked();
  await teacher.getByRole("button", { name: "Cancel" }).click();

  await edit(teacher);
  await teacher.getByRole("button", { name: "Delete unit" }).click();
  await teacher.getByRole("button", { name: "Delete for good" }).click();
  await expect(cardOf(teacher)).toHaveCount(0);
});

test("two staff edit one assignment, one on an Arabic phone: scheduled work stays hidden from the student", async ({
  as,
}) => {
  const title = `Journey: two forms ${crypto.randomUUID().slice(0, 8)}`;
  const principal = await as("staff-principal");
  const teacher = await as("staff-math", { phone: true, language: "ar", refused: 400 });
  const student = await as("student-demo-10", { refused: 404 });
  const theirs = principal.getByRole("dialog", { name: "Edit assignment" });
  const mine = teacher.getByRole("dialog", { name: "تعديل الواجب" });
  const told = mine.getByRole("group", { name: /تغيّر هذا بعد أن فتحته/ });
  const edit = async (page: Page) =>
    page.getByRole("button", { name: page === teacher ? "تعديل" : "Edit", exact: true }).click();

  await open(principal, work);
  await principal.getByRole("button", { name: "New assignment" }).click();
  const form = principal.getByRole("dialog", { name: "New assignment" });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Due").fill("2026-12-11T15:00");
  await form.getByRole("button", { name: "Save assignment" }).click();
  await principal.getByRole("main").getByRole("link", { name: title }).click();
  await expect(principal.getByRole("heading", { name: `Grade: ${title}` })).toBeVisible();
  const path = new URL(principal.url()).pathname;
  const studentSees = async (seen: boolean) => {
    await student.goto(`/work/${path.split("/").at(-1)}`);
    await expect(
      seen
        ? student.getByRole("heading", { name: title })
        : student.getByText("Assignment not found"),
    ).toBeVisible();
  };
  await studentSees(true);

  // The teacher's form is open while the principal schedules the work and rewrites its text.
  await open(teacher, path);
  await edit(teacher);
  await edit(principal);
  await theirs.getByLabel("Show to students on").fill("2027-05-01");
  await theirs.getByLabel("Instructions").fill("Bring a ruler.");
  await theirs.getByRole("button", { name: "Save assignment" }).click();
  await expect(theirs).toBeHidden();

  await mine.getByLabel("العنوان").fill(`${title}, typo fixed`);
  await mine.getByRole("button", { name: "حفظ الواجب" }).tap();
  await expect(told).toBeFocused();
  await expect(told).toContainText("سيرى الطلاب وأولياء الأمور هذا الواجب");
  expect(await fits(teacher)).toBe(true);
  expect(await mine.evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  await studentSees(false);

  await told.getByRole("button", { name: "تجاهل نسختي وتحميل النسخة الأخرى" }).tap();
  await expect(told).toHaveCount(0);
  await expect(mine.getByLabel("التعليمات")).toHaveValue("Bring a ruler.");
  await expect(mine.getByLabel("يظهر للطلاب في")).toHaveValue("2027-05-01");

  // The principal shows it; the teacher's form, which still has the later day, wins by choice.
  await edit(principal);
  await theirs.getByLabel("Show to students on").fill("");
  await theirs.getByRole("button", { name: "Save assignment" }).click();
  await expect(theirs).toBeHidden();
  await mine.getByLabel("التعليمات").fill("Bring a compass.");
  await mine.getByRole("button", { name: "حفظ الواجب" }).tap();
  await expect(told).toBeVisible();
  await expect(told).not.toContainText("سيرى الطلاب");
  await told.getByRole("button", { name: "حفظ نسختي بدل النسخة الأخرى" }).tap();
  await expect(mine).toBeHidden();
  await studentSees(false);
  await open(principal, path);
  await edit(principal);
  await expect(theirs.getByLabel("Instructions")).toHaveValue("Bring a compass.");
  await expect(theirs.getByLabel("Show to students on")).toHaveValue("2027-05-01");

  // The teacher shows it, but the reply is lost; the principal schedules it again, for the same day.
  await edit(teacher);
  await mine.getByLabel("يظهر للطلاب في").fill("");
  await loseReply(teacher, "assignments/save");
  await mine.getByRole("button", { name: "حفظ الواجب" }).tap();
  await expect(mine.getByText("لم نتمكن من معرفة ما إذا تم الحفظ.")).toBeVisible();
  await studentSees(true);
  await open(principal, path);
  await edit(principal);
  await theirs.getByLabel("Show to students on").fill("2027-05-01");
  await theirs.getByRole("button", { name: "Save assignment" }).click();
  await expect(theirs).toBeHidden();
  await mine.getByRole("button", { name: "حفظ الواجب" }).tap();
  await expect(told).toContainText("سيرى الطلاب وأولياء الأمور هذا الواجب");
  await studentSees(false);
});
