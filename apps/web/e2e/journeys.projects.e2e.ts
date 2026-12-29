import { expect, type Page } from "@playwright/test";
import * as z from "zod";
import { open, test } from "./people.ts";

// Who can see a project (issue 843): all staff, or only the people on it. The principal opens every one.

const cannotOpen =
  "You can't open that project. It may have been deleted, or only the people on it can see it.";
const Listed = z.object({
  json: z.object({ projects: z.array(z.object({ id: z.string(), title: z.string() })) }),
});
const asks = (page: Page) =>
  page.getByRole("dialog").getByRole("group", { name: "Who can see it?" });
const list = async (page: Page) => {
  await open(page, "/projects");
  await page.getByRole("group", { name: "View" }).getByText("List", { exact: true }).click();
  // The seeded projects are in, so one that isn't there is left out, not late.
  await expect(page.getByRole("button", { name: "Science fair", exact: true })).toBeVisible();
};

test("a teacher keeps a new project to the people on it, then opens it to all staff", async ({
  as,
}) => {
  const teacher = await as("staff-math");
  const title = `Journey: thank-you gifts ${crypto.randomUUID()}`;
  await list(teacher);
  await teacher.getByRole("button", { name: "New project" }).click();
  const form = teacher.getByRole("dialog", { name: "New project" });
  await expect(form.getByText(/Don't put student details here/).first()).toBeVisible();
  await expect(asks(teacher).getByRole("radio", { name: "All staff" })).toBeChecked();
  await expect(form.getByText("The principal can open every project.")).toBeVisible();
  await form.getByLabel("Title").fill(title);
  await asks(teacher).getByRole("radio", { name: "Only the people on it" }).check();
  await form.getByRole("button", { name: "Add project" }).click();
  const sheet = teacher.getByRole("dialog", { name: title });
  await expect(sheet.getByText("Only the people on it can see this.")).toBeVisible();

  // Another teacher doesn't find it on the list, and its link says nothing about it.
  const other = await as("staff-homeroom-2");
  await list(other);
  await expect(other.getByText(title)).toHaveCount(0);
  await expect(other.getByText(cannotOpen)).toHaveCount(0);
  // Nothing on screen links to a project by itself, so its ID comes from the list the app reads.
  const answer = await teacher.request.post("/rpc/projects/list", {
    headers: { origin: new URL(teacher.url()).origin },
    data: {},
  });
  const { projects } = Listed.parse(await answer.json()).json;
  const id = projects.find((p) => p.title === title)?.id;
  expect(id).toBeDefined();
  const link = `/projects?open=${id}`;
  await open(other, link);
  await expect(other.getByText(cannotOpen)).toBeVisible();
  await expect(other.getByRole("dialog")).toHaveCount(0);
  await expect(other.getByText(title)).toHaveCount(0);

  // The principal opens it by the same link.
  const principal = await as("staff-principal");
  await open(principal, link);
  await expect(
    principal.getByRole("dialog", { name: title }).getByText("Only the people on it can see this."),
  ).toBeVisible();

  // The teacher opens it up, and is told what that shows before saving.
  await sheet.getByRole("button", { name: "Edit details" }).click();
  await expect(asks(teacher).getByRole("radio", { name: "Only the people on it" })).toBeChecked();
  await asks(teacher).getByRole("radio", { name: "All staff" }).check();
  await expect(teacher.getByRole("dialog").getByRole("status")).toHaveText(
    "When you save, all staff will see this project with its files, steps, comments and history.",
  );
  await teacher.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
  await expect(sheet.getByText("All staff can see this.")).toBeVisible();
  await expect(sheet.getByText(`let all staff see ${title}`)).toBeVisible();

  await open(other, link);
  await expect(
    other.getByRole("dialog", { name: title }).getByText("All staff can see this."),
  ).toBeVisible();
  await expect(other.getByText(cannotOpen)).toHaveCount(0);
});

test("a helper still opens a project the principal closes; giving one away says it will be out of reach", async ({
  as,
}) => {
  // Seeded: the principal's, with Sara Mansour (staff-math) helping.
  const title = "Accreditation self-study";
  const link = "/projects?open=project-accreditation";
  const [principal, helper, office] = await Promise.all([
    as("staff-principal"),
    as("staff-math"),
    as("staff-office"),
  ]);
  const close = async (choice: "Only the people on it" | "All staff") => {
    await open(principal, link);
    await principal.getByRole("button", { name: "Edit details" }).click();
    await asks(principal).getByRole("radio", { name: choice }).check();
    await principal.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
    await expect(principal.getByRole("button", { name: "Edit details" })).toBeVisible();
  };
  await close("Only the people on it");
  await open(helper, link);
  await expect(helper.getByRole("dialog", { name: title })).toBeVisible();
  await open(office, link);
  await expect(office.getByText(cannotOpen)).toBeVisible();
  await expect(office.getByText(title)).toHaveCount(0);
  await close("All staff");
  await open(office, link);
  await expect(office.getByRole("dialog", { name: title })).toBeVisible();

  // The office gives its own project, kept to the people on it, to someone else: nothing is saved here.
  await open(office, "/projects?open=project-fundraiser");
  await office.getByRole("button", { name: "Edit details" }).click();
  await asks(office).getByRole("radio", { name: "Only the people on it" }).check();
  const says = office.getByRole("dialog").getByRole("status");
  await expect(says).toBeEmpty();
  await office.getByRole("dialog").getByLabel("Owner").click();
  await office.getByRole("option", { name: "Sara Mansour" }).click();
  await expect(says).toHaveText(
    "When you save, you won't be on this project, so you won't be able to open it.",
  );
});

test("on an Arabic phone the office picks who can see a project, and a refused link says so", async ({
  as,
}) => {
  const page = await as("staff-office", { phone: true, language: "ar" });
  /** Nothing is cut off or wider than the phone. */
  const fits = () =>
    expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
      .toBeLessThanOrEqual(0);
  await open(page, "/projects?open=project-none");
  await expect(
    page.getByText("لا يمكنك فتح هذا المشروع. ربما حُذف، أو أنه للمشاركين فيه فقط."),
  ).toBeInViewport({ ratio: 1 });
  await fits();

  const title = `Journey: phone project ${crypto.randomUUID()}`;
  await page.getByRole("button", { name: "مشروع جديد" }).click();
  const popup = page.getByRole("dialog");
  await popup.getByLabel("العنوان").fill(title);
  const choice = popup.getByRole("group", { name: "من يمكنه رؤيته؟" });
  const onlyPeople = choice.getByRole("radio", { name: "المشاركون فيه فقط" });
  // Scrolled only as far as the choice itself: what it means is on screen too (issue 998).
  await onlyPeople.evaluate((radio) => radio.scrollIntoView({ block: "end" }));
  await onlyPeople.check();
  await expect(choice.getByText("ويمكن للمدير فتح كل المشاريع.")).toBeInViewport({ ratio: 1 });
  await expect(popup.getByRole("button", { name: "أضف المشروع" })).toBeInViewport({ ratio: 1 });
  await fits();
  await popup.getByRole("button", { name: "أضف المشروع" }).click();
  const sheet = page.getByRole("dialog", { name: title });
  await expect(sheet.getByText("لا يراه إلا المشاركون فيه. ويمكن للمدير فتحه أيضًا.")).toBeInViewport({
    ratio: 1,
  });

  await sheet.getByRole("button", { name: "عدّل التفاصيل" }).click();
  // What saving does is on screen beside Save, wherever the form is scrolled to.
  const says = popup.getByRole("status");
  await popup.getByLabel("المسؤول").click();
  await page.getByRole("option", { name: "Sara Mansour" }).click();
  await expect(says).toHaveText(
    "عند الحفظ لن تكون من المشاركين في هذا المشروع، فلن تتمكن من فتحه.",
  );
  await expect(says).toBeInViewport({ ratio: 1 });
  await choice.getByRole("radio", { name: "كل الموظفين" }).check();
  await expect(says).toHaveText(
    "عند الحفظ سيرى كل الموظفين هذا المشروع بملفاته وخطواته وتعليقاته وسجله.",
  );
  await expect(says).toBeInViewport({ ratio: 1 });
  await expect(popup.getByRole("button", { name: "احفظ" })).toBeInViewport({ ratio: 1 });
  await fits();
  await popup.getByRole("button", { name: "احفظ" }).click();
  await expect(sheet.getByText("يمكن لكل الموظفين رؤية هذا.")).toBeVisible();
});
