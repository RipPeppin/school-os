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
import { open, test, toast } from "./people.ts";

// A parent says why a child is away today (issue 769), with a class and a family of the test's own.
test.describe.configure({ timeout: 240_000 });

const wider = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("each parent says why, the teacher corrects the mark, and the office sees every reason @staffing", async ({
  as,
}) => {
  const f = family();
  const office = await as("staff-office");
  const art = await importClassWithTeacher(office, await as("staff-principal"));
  // Sami's parents: Asma and James share a home. The office stopped messages with Karim, who is
  // treated as living apart.
  const child = (parent: string) =>
    csv(
      STUDENTS,
      `${f.id(1)},Sami,${f.name},5,${parent},${f.name},${f.email(parent.toLowerCase())},`,
    );
  await open(office, "/import");
  await importAll(office, "Students and families", child("Asma"), 1);
  await importAll(office, "Class lists", csv(CLASS_LIST, `${art.fileId},${f.id(1)}`));
  for (const parent of ["James", "Karim"]) {
    await open(office, "/import");
    await office
      .getByRole("group", { name: "What to import" })
      .getByRole("button", { name: "Students and families" })
      .click();
    await choose(office, "journey.csv", child(parent));
    await office.getByRole("button", { name: "Check what will happen" }).click();
    await office.getByRole("button", { name: /^Import \d+ changes?$/ }).click();
    await finished(office);
  }
  const teacher = await as(art.teacherId);
  // View as lists only the seeded people, so the test asks the server for the parents' IDs.
  const classes: {
    students: { student: { id: string }; guardians: { id: string; givenName: string }[] }[];
  }[] = await (await teacher.request.get("/api/me/recipients")).json();
  const [sami] = classes.flatMap((c) => c.students);
  const samiId = sami?.student.id ?? "no Sami";
  const idOf = (name: string) =>
    sami?.guardians.find((p) => p.givenName === name)?.id ?? `no ${name}`;
  await open(office, `/students/${samiId}`);
  await office.getByRole("button", { name: `Stop messages about Sami: Karim ${f.name}` }).click();
  const stop = office.getByRole("dialog");
  await stop.getByRole("textbox", { name: /^Reason/ }).fill("Made-up order on file");
  await stop.getByRole("button", { name: "Stop messages about Sami" }).click();
  await expect(stop).toBeHidden();

  const HOME = `/?student=${samiId}`;
  const absence = (page: Page) =>
    page
      .getByRole("main")
      .getByRole("listitem")
      .filter({ hasText: /Sami was marked (absent|late) today/ });
  const mark = async (name: "Absent" | "Late" | "Present") => {
    await open(teacher, `/classes/${art.sectionId}/attendance`);
    const row = teacher.getByRole("group", { name: /^Sami / });
    // Pressing the chosen mark again means present.
    if (name === "Present") await row.getByRole("button", { pressed: true }).click();
    else await row.getByRole("button", { name }).click();
    await teacher.getByRole("button", { name: /^Save: / }).click();
    await expect(toast(teacher, "Attendance saved")).toBeVisible();
  };
  await mark("Absent");

  // Asma, on a phone. She reads where it goes before she sends anything.
  const asma = await as(idOf("Asma"), { phone: true, refused: 500 });
  await asma.setViewportSize({ width: 360, height: 740 });
  await open(asma, HOME);
  await absence(asma).getByRole("button", { name: "Give a reason: Sami" }).tap();
  const form = asma.getByRole("form", { name: "Why Sami is away" });
  await expect(form.getByText(/^This goes to the school office/)).toBeVisible();
  await expect(form.getByText(/without medical details/)).toBeVisible();
  expect(await wider(asma)).toBe(0);

  // The answer never comes: what she wrote stays, and nothing says it was sent.
  const box = form.getByRole("textbox", { name: "Or write another reason" });
  await box.fill("Dentist at 9, back by noon");
  await asma.route("**/rpc/attendance/giveReason", (route) => route.fulfill({ status: 500 }));
  await form.getByRole("button", { name: "Send", exact: true }).tap();
  await expect(form.getByText(/^We couldn't confirm that the office has it/)).toBeVisible();
  await expect(box).toHaveValue("Dentist at 9, back by noon");
  await expect(asma.getByText("Sent to the office:")).toHaveCount(0);
  await asma.unroute("**/rpc/attendance/giveReason");
  await form.getByRole("button", { name: "Send", exact: true }).tap();
  await expect(absence(asma).getByRole("status")).toContainText(
    "Sent to the office: Dentist at 9, back by noon",
  );
  const change = absence(asma).getByRole("button", { name: "Change: Sami" });
  await expect(change).toBeFocused();
  // A mistake is fixed the same day, here with a ready-made reason.
  await change.tap();
  await expect(box).toHaveValue("Dentist at 9, back by noon");
  await form.getByRole("button", { name: "Appointment", exact: true }).tap();
  await expect(absence(asma).getByRole("status")).toContainText("Sent to the office: Appointment");

  // James lives with her, so he sees what she said, and adds his own by keyboard without replacing it.
  const james = await as(idOf("James"));
  await open(james, HOME);
  await expect(absence(james)).toContainText(`Asma ${f.name} told the office: Appointment`);
  const add = absence(james).getByRole("button", { name: "Add your own reason: Sami" });
  await add.focus();
  await james.keyboard.press("Enter");
  await james.getByRole("textbox", { name: "Or write another reason" }).focus();
  await james.keyboard.type("Back after lunch");
  await james.keyboard.press("Enter");
  await expect(absence(james).getByRole("status")).toContainText(
    "Sent to the office: Back after lunch",
  );

  // Karim stays apart: he is asked as if nobody had answered, in Arabic on a phone.
  const karim = await as(idOf("Karim"), { phone: true, language: "ar" });
  await karim.setViewportSize({ width: 360, height: 740 });
  await open(karim, HOME);
  const his = karim
    .getByRole("main")
    .getByRole("listitem")
    .filter({ has: karim.getByRole("button", { name: /^اذكر السبب/ }) });
  await expect(his).toBeVisible();
  await expect(karim.getByRole("main")).not.toContainText(
    /Asma|James|Back after lunch|Appointment/,
  );
  await his.getByRole("button", { name: /^اذكر السبب/ }).tap();
  await karim.getByRole("button", { name: "سفر عائلي" }).tap();
  await expect(karim.getByRole("status").filter({ hasText: "أُرسل إلى المكتب" })).toContainText(
    "سفر عائلي",
  );
  expect(await wider(karim)).toBe(0);
  await open(asma, HOME);
  await expect(absence(asma)).toContainText(`James ${f.name} told the office: Back after lunch`);
  await expect(asma.getByRole("main")).not.toContainText(/Karim|Family travel/);

  // The office sees all three, each with who said it, and writes its own beside them.
  await open(office, "/");
  const absences = office.getByRole("region", { name: "Today's absences" });
  const row = absences.getByRole("listitem").filter({ hasText: `Sami ${f.name}` });
  await expect(row).toContainText("Reason given");
  await expect(row).toContainText(/From Asma .+: Appointment/);
  await expect(row).toContainText(/From James .+: Back after lunch/);
  await expect(row).toContainText(/From Karim .+: Family travel/);

  // The teacher corrects the mark to late, then present, then absent again: the reasons stay.
  await mark("Late");
  await open(office, "/");
  await expect(absences.getByRole("heading", { name: "More reasons from parents" })).toBeVisible();
  await expect(row).toContainText(/Late/);
  await expect(row).toContainText(/From Asma .+: Appointment/);
  await mark("Present");
  await open(asma, HOME);
  await expect(absence(asma)).toHaveCount(0);
  await mark("Absent");
  await open(asma, HOME);
  await expect(absence(asma).getByRole("status")).toContainText("Sent to the office: Appointment");
  await expect(teacher.getByText(/Appointment|Back after lunch|Family travel/)).toHaveCount(0);

  await open(office, "/");
  await row.getByRole("button", { name: `Correct: Sami ${f.name}` }).click();
  await row.getByLabel(`Reason Sami ${f.name} is away`).fill("Medical appointment, confirmed");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(toast(office, "Reason saved")).toBeVisible();
  await expect(row).toContainText("Office: Medical appointment, confirmed");
  await expect(row).toContainText(/From Asma .+: Appointment/);
  // Parents keep their own words, and never see the office's.
  await open(karim, HOME);
  await expect(karim.getByRole("main")).toContainText("سفر عائلي");
  await expect(karim.getByRole("main")).not.toContainText("confirmed");
});

test("the principal changes the ready-made reasons, and long ones fit a phone in Arabic", async ({
  as,
}) => {
  const principal = await as("staff-principal");
  const reasons = principal.getByRole("textbox", { name: /^Ready-made reasons/ });
  const save = principal.getByRole("button", { name: "Save reasons" });
  await open(principal, "/school-settings");
  await expect(reasons).toHaveValue("Sick\nAppointment\nFamily travel");
  await reasons.fill("Sick\nsick");
  await save.click();
  await expect(principal.getByText(/^Use up to 8 different reasons/)).toBeVisible();
  const long = "موعد مع الطبيب خارج المدينة طوال اليوم";
  await reasons.fill(`Sick\nAppointment\nFamily travel\n${long}`);
  await save.click();
  await expect(toast(principal, "Saved")).toBeVisible();

  // Nadia's Maryam is absent in the fake school.
  const nadia = await as("guardian-demo-1", { phone: true, language: "ar" });
  await nadia.setViewportSize({ width: 360, height: 740 });
  await open(nadia, "/?student=student-demo-k5");
  const main = nadia.getByRole("main");
  await main.getByRole("button", { name: /^اذكر السبب/ }).tap();
  const choice = main.getByRole("button", { name: long });
  await expect(choice).toBeVisible();
  const size = await choice.boundingBox();
  expect(size?.height).toBeGreaterThanOrEqual(44);
  expect(await wider(nadia)).toBe(0);

  await reasons.fill("Sick\nAppointment\nFamily travel");
  await save.click();
  await expect(toast(principal, "Saved").first()).toBeVisible();
});
