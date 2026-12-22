import { expect, type Page } from "@playwright/test";
import { open, test, toast } from "./people.ts";

// The office's Home only says everyone is here once every class register is in (issue 764). Runs
// alone: it needs a day with no register taken, then takes all of them. The fake school's today is
// Wednesday, Dec 9.
test.describe.configure({ timeout: 120_000 });

const TODAY = "2026-12-09";

/** One server call as the person signed in on `page`, for the registers not worth clicking through. */
async function call(page: Page, procedure: string, input: unknown) {
  const res = await page.request.post(`/rpc/${procedure}`, {
    data: { json: input },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(res.status(), await res.text()).toBe(200);
  const { json } = await res.json();
  return json;
}

test("the office sees attendance isn't taken, then what is missing, then that everyone is here", async ({
  as,
}) => {
  const office = await as("staff-office");
  const home = office.getByRole("main");
  const everyone = home.getByText("Everyone is here today.");

  await open(office, "/");
  await expect(home.getByText("Attendance hasn't been taken yet.")).toBeVisible();
  await expect(everyone).toHaveCount(0);

  // A teacher takes one class.
  const teacher = await as("staff-math");
  await open(teacher, "/classes");
  await teacher
    .getByRole("main")
    .getByRole("link", { name: /^Take attendance/ })
    .first()
    .click();
  await teacher.getByRole("button", { name: "Save: everyone present" }).click();
  await expect(toast(teacher, "Attendance saved")).toBeVisible();
  await open(office, "/");
  await expect(home.getByText(/^\d+ class registers are still missing\.$/)).toBeVisible();
  await expect(everyone).toHaveCount(0);

  // The rest come in.
  const principal = await as("staff-principal");
  await open(principal, "/");
  const sections: { id: string; days: number[] }[] = await call(principal, "core/sections", {});
  for (const { id } of sections.filter((s) => s.days.includes(3))) {
    const register = await call(principal, "attendance/sectionToday", { sectionId: id });
    const entries = register.entries.map((e: { student: { id: string } }) => ({
      studentId: e.student.id,
      status: "present",
    }));
    await call(principal, "attendance/take", { sectionId: id, date: TODAY, entries });
  }
  await open(office, "/");
  await expect(everyone).toBeVisible();
  await expect(home.getByText(/still missing|hasn't been taken/)).toHaveCount(0);
});
