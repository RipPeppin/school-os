import { expect } from "@playwright/test";
import { open, test } from "./people.ts";

// A refresh in the background that fails leaves the editor open with what was typed (issue 981).
test("a teacher keeps a half-written question through a failed refresh", async ({ as }) => {
  const teacher = await as("staff-math", { refused: 500 });
  await teacher.clock.install();
  await open(teacher, "/classes");
  await teacher.getByRole("main").getByRole("link", { name: "Geometry" }).first().click();
  await teacher.getByRole("link", { name: "Assignments", exact: true }).click();
  await teacher.getByRole("main").getByRole("link", { name: "Triangle basics" }).click();
  await teacher.getByRole("main").getByRole("link", { name: "Questions" }).click();
  const question = teacher.getByLabel("Question", { exact: true }).first();
  await question.fill("Half a question");

  // Every call fails, then the connection "returns", so the screen asks again and gives up.
  let failures = 0;
  await teacher.route("**/rpc/**", (route) => {
    if (route.request().url().endsWith("/quizzes/get")) failures += 1;
    return route.fulfill({ status: 500, body: "" });
  });
  await teacher.clock.fastForward("01:00");
  await teacher.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  // The first try and its three retries.
  await expect.poll(() => failures).toBe(4);
  await teacher.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  await expect(question).toHaveValue("Half a question");

  await teacher.unroute("**/rpc/**");
  await teacher.getByRole("button", { name: "Save questions" }).click();
  await expect(teacher.getByText("Questions saved").first()).toBeVisible();
});
