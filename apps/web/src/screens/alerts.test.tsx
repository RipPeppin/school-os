// @vitest-environment happy-dom-server
// Emergency alerts on the screen (issue 734): what the sender reads when something goes wrong once
// the texts may be out, and which alerts lead a staff Home.
import { type Alert, AlertTemplate, type ApiClient } from "@school-os/contract";
import { act } from "react";
import { beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { FAKE_SCHOOL_NOW } from "../../../server/src/test-databases.ts";
import {
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findField,
  findText,
  queryText,
  renderApp,
  type,
  waitFor,
} from "../testing/app.tsx";

type Send = ApiClient["alerts"]["send"];

// Loaded once testing/app.tsx has pointed CONTROL_DATABASE_URL at this file's own databases: a
// top-level import would read it earlier and work on the shared control database's schools.
let setNow: typeof import("../../../server/src/clock.ts").setNow;
let config: typeof import("../../../server/src/config.ts").config;
let index: typeof import("../../../server/src/db/index.ts");
beforeAll(async () => {
  index = await import("../../../server/src/db/index.ts");
  ({ setNow } = await import("../../../server/src/clock.ts"));
  ({ config } = await import("../../../server/src/config.ts"));
});

/** The principal's client with parts of `alerts` replaced; `real` is the server's own. */
function withAlerts(replace: (real: ApiClient["alerts"]) => Partial<ApiClient["alerts"]>) {
  const { client } = fakeSchool(DEMO.principal);
  const parts = replace(client.alerts);
  const alerts = new Proxy(client.alerts, {
    get: (target, key) => Reflect.get(parts, key) ?? Reflect.get(target, key),
  });
  return new Proxy(client, {
    get: (target, key) => (key === "alerts" ? alerts : Reflect.get(target, key)),
  });
}

/** Opens the review step of a closure alert and returns its Send button. */
async function review(client: ApiClient) {
  await renderApp("/alerts", { client });
  const next = await findButton("Review and send");
  await waitFor(() => !next.hasAttribute("disabled"), "the audience");
  await click(next);
  return findButton(/^Send to \d+ phones$/);
}

describeServer("sending an emergency alert", () => {
  it("never says a lost answer means nothing was sent", async () => {
    let answer: "timeout" | "dropped" = "timeout";
    const client = withAlerts((real) => ({
      // The server gets the alert and texts every family; its answer is what goes missing.
      send: (async (input) => {
        await real.send(input);
        throw answer === "timeout"
          ? new DOMException("Timed out", "TimeoutError")
          : new TypeError("Failed to fetch");
      }) satisfies Send,
    }));
    const button = await review(client);
    for (const way of ["timeout", "dropped"] as const) {
      answer = way;
      await click(button);
      await findText("We lost the answer, so we can't tell whether the alert went out.");
      await waitFor(() => !button.hasAttribute("disabled"), "the answer");
      expect(queryText("wasn't sent")).toBe(false);
    }
  });

  it("keeps saying it can't tell, on both steps, until an alert to families is sent", async () => {
    let lost = true;
    const client = withAlerts((real) => ({
      send: (async (input) => {
        if (lost && !input.test) throw new TypeError("Failed to fetch");
        return real.send(input);
      }) satisfies Send,
    }));
    const warned = () => queryText("We lost the answer, so we can't tell whether the alert went");
    await click(await review(client));
    await waitFor(warned, "the warning");
    await click(await findButton("Back to edit"));
    await findButton("Review and send");
    expect(warned()).toBe(true);
    await click(await findButton("Send a test to me"));
    await findText("Test sent to your phone.");
    expect(warned()).toBe(true);
    await click(await findButton("Review and send"));
    const again = await findButton(/^Send to \d+ phones$/);
    expect(warned()).toBe(true);
    lost = false;
    await click(again);
    await findText("Alert sent");
    await click(await findButton("Write “All clear”"));
    await findButton("Review and send");
    expect(warned()).toBe(false);
  });

  const lost = "We lost the answer, so we can't tell whether the alert went out.";
  const refusedToo = `This try wasn't sent, but an earlier one may have gone out. ${lost}`;
  /** A send whose answer is lost, then one the server refuses; returns the Send button. */
  async function lostThenRefused(school: ReturnType<typeof fakeSchool>) {
    const button = await review(school.client);
    school.network.offline = true;
    await click(button);
    await findText(lost);
    expect(queryText("This try wasn't sent")).toBe(false);
    school.network.offline = false;
    school.network.refuse = "alerts/send";
    await click(button);
    await findText(refusedToo);
    return button;
  }

  it("keeps the warning when a retry after a lost answer is refused", async () => {
    await lostThenRefused(fakeSchool(DEMO.principal));
    expect(queryText("Please try again")).toBe(false);
    await click(await findButton("Back to edit"));
    await findButton("Review and send");
    expect(queryText(refusedToo)).toBe(true);
    // A refused test is told as a test, and leaves the warning.
    await click(await findButton("Send a test to me"));
    await findText("The test wasn't sent.");
    expect(queryText("Please try again")).toBe(false);
    expect(queryText(lost)).toBe(true);
  });

  it("clears the warning once a retry after a refusal is sent", async () => {
    const school = fakeSchool(DEMO.principal);
    const button = await lostThenRefused(school);
    school.network.refuse = undefined;
    await click(button);
    await findText("Alert sent");
    await click(await findButton("Write “All clear”"));
    await findButton("Review and send");
    expect(queryText("We lost the answer")).toBe(false);
    expect(queryText("This try wasn't sent")).toBe(false);
  });

  it("says only that nothing was sent when the server has no SMS provider", async () => {
    const { client } = fakeSchool(DEMO.principal);
    const logged = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const button = await review(client);
    // As a real school's server without Twilio: the refusal comes through its HTTP handler.
    config.dev = false;
    onTestFinished(() => {
      config.dev = true;
      logged.mockRestore();
    });
    const only = async () => {
      await findText("Nothing was sent: text messages aren't set up on this server.");
      for (const other of ["We lost the answer", "Please try again", "Something went wrong on our"])
        expect(queryText(other)).toBe(false);
    };
    await click(button);
    await only();
    await click(await findButton("Back to edit"));
    expect(queryText("Nothing was sent")).toBe(false);
    await click(await findButton("Send a test to me"));
    await only();
  });

  it("still says it wasn't sent when the server turned it away", async () => {
    const school = fakeSchool(DEMO.principal);
    const button = await review(school.client);
    school.network.refuse = "alerts/send";
    await click(button);
    await findText("The alert wasn't sent. Please try again.");
    expect(queryText("We lost the answer")).toBe(false);
  });

  it("shows the report from the answer, with what failed, while nothing else loads", async () => {
    let gone = false;
    const client = withAlerts((real) => ({
      audience: (() =>
        gone
          ? new Promise<never>(() => {})
          : real.audience()) satisfies ApiClient["alerts"]["audience"],
      send: (async (input) => {
        const sent: Alert = await real.send(input);
        gone = true;
        return {
          ...sent,
          report: { ...sent.report, inApp: "families", noticeFailed: true, recordFailed: true },
        };
      }) satisfies Send,
    }));
    await click(await review(client));
    await findText("Alert sent");
    await findText("The texts went out, so don't send the alert again. Keep a note of this report");
    // The setting was off, so staff aren't mentioned.
    await findText("Families don't see this message in the app.");
    expect(queryText("Tell staff another way")).toBe(false);
  });

  const languages = [
    {
      language: "en" as const,
      next: "Review and send",
      send: /^Send to \d+ phones$/,
      wait: "The alert is still being sent. This can take a few minutes.",
      title: "Alert sent",
      delivered: "Delivered",
      unsure: "We lost the answer",
    },
    {
      language: "ar" as const,
      next: "راجع وأرسل",
      send: /^أرسل إلى/,
      wait: "ما زال التنبيه يُرسل. قد يستغرق ذلك بضع دقائق.",
      title: "أُرسل التنبيه",
      delivered: "وصلت",
      unsure: "لم يصلنا الرد",
    },
  ];
  it.each(languages)(
    "ends a send that takes 60 seconds with its report, $language",
    async (says) => {
      const school = fakeSchool(DEMO.principal);
      await school.client.core.setLanguage({ language: says.language });
      onTestFinished(async () => {
        await school.client.core.setLanguage({ language: "en" });
      });
      await renderApp("/alerts", { client: school.client });
      const next = await findButton(says.next);
      await waitFor(() => !next.hasAttribute("disabled"), "the audience");
      await click(next);
      const button = await findButton(says.send);
      // A minute at a hundredth of its length, with the app's limits shortened the same way.
      const realTimeout = AbortSignal.timeout.bind(AbortSignal);
      const limit = vi
        .spyOn(AbortSignal, "timeout")
        .mockImplementation((ms) => realTimeout(ms / 100));
      onTestFinished(() => limit.mockRestore());
      school.network.held = new Promise((r) => setTimeout(r, 600));
      await click(button);
      await findText(says.wait);
      expect(button.hasAttribute("disabled")).toBe(true);
      await findText(says.title);
      await findText(says.delivered);
      expect(queryText(says.unsure)).toBe(false);
      expect(queryText(says.wait)).toBe(false);
    },
  );

  it("says it can't tell as soon as the browser goes offline during a send", async () => {
    const school = fakeSchool(DEMO.principal);
    const button = await review(school.client);
    school.network.held = new Promise(() => {}); // No answer ever comes.
    await click(button);
    await findText("The alert is still being sent.");
    await act(async () => window.dispatchEvent(new Event("offline")));
    const unsure = "We lost the answer, so we can't tell whether the alert went out.";
    await findText(unsure);
    expect(queryText("The alert is still being sent.")).toBe(false);
    // Back online, nothing is sent again by itself and the warning stays.
    school.network.held = undefined;
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(queryText("The alert is still being sent.")).toBe(false);
    expect(queryText(unsure)).toBe(true);
  });

  it("offers no second send to someone who leaves while an alert is being sent and comes back", async () => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    let calls = 0;
    const client = withAlerts((real) => ({
      send: (async (input) => {
        calls++;
        await answered;
        return real.send(input);
      }) satisfies Send,
    }));
    const { router } = await renderApp("/alerts", { client });
    const next = await findButton("Review and send");
    await waitFor(() => !next.hasAttribute("disabled"), "the audience");
    await click(next);
    await click(await findButton(/^Send to \d+ phones$/));
    await findText("The alert is still being sent.");
    await act(() => router.navigate({ to: "/" }));
    await findText("Announcements");
    await act(() => router.navigate({ to: "/alerts" }));
    await findText("The alert is still being sent.");
    expect(queryText("We lost the answer")).toBe(false);
    expect((await findButton("Send a test to me")).hasAttribute("disabled")).toBe(true);
    await click(await findButton("Review and send"));
    const again = await findButton("Sending…");
    expect(again.hasAttribute("disabled")).toBe(true);
    await click(again);
    answer();
    // This page never gets the report, so it says to check before sending again.
    await findText("We lost the answer, so we can't tell whether the alert went out.");
    expect(queryText("The alert is still being sent.")).toBe(false);
    expect(calls).toBe(1);
  });

  it("sends once when the button is clicked twice with no gap", async () => {
    let calls = 0;
    const client = withAlerts((real) => ({
      send: ((input) => {
        calls++;
        return real.send(input);
      }) satisfies Send,
    }));
    const button = await review(client);
    await act(async () => {
      button.click();
      button.click();
    });
    await findText("Alert sent");
    expect(calls).toBe(1);
  });
});

describeServer("an alert's report beside the sender's Home", () => {
  const failures = [["record"], ["notice"], ["record", "notice"]] as const;
  const cases = AlertTemplate.options.flatMap((template) =>
    failures.map((steps) => ({ template, steps, name: `${template}: ${steps.join(" and ")}` })),
  );
  it.each(cases)("agrees with Home when these fail, $name", async ({ template, steps }) => {
    const logged = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { db } = (await index.schoolForHost("localhost"))!;
    await db.execute("delete from alert");
    await db.execute("delete from announcement where alert_to is not null");
    const { client } = fakeSchool(DEMO.principal);
    const allClear = template === "allClear";
    if (allClear)
      await client.alerts.send({ template: "closure", message: "Burst pipe.", test: false });
    const failed = (step: string) => steps.some((s) => s === step);
    const tables = [failed("record") && "alert", failed("notice") && "announcement"].filter(
      Boolean,
    );
    for (const table of tables)
      await db.execute(`alter table ${table} add constraint broken check (false) not valid`);
    onTestFinished(async () => {
      logged.mockRestore();
      for (const table of tables) await db.execute(`alter table ${table} drop constraint broken`);
    });

    await renderApp(`/alerts?template=${template}`, { client });
    const box = await findField("Message");
    if (template === "custom") await type(box, "Our own words.");
    const message = box.value;
    const next = await findButton("Review and send");
    await waitFor(() => !next.hasAttribute("disabled"), "the audience");
    await click(next);
    await click(await findButton(/^Send to \d+ phones$/));
    await findText("Alert sent");
    const says = (text: string, expected: boolean) =>
      expect([text, queryText(text)]).toEqual([text, expected]);
    says("The texts went out, so don't send the alert again.", failed("record") && !allClear);
    says("Home won't show this alert as still open.", failed("record") && !allClear);
    says(
      "Home may still say today's alert is open, but don't send “All clear” again.",
      failed("record") && allClear,
    );
    says("Families and other staff don't see this message in the app.", failed("notice"));
    says("Staff see it in the app too, at the top of Home.", !failed("notice"));

    await click(await findButton("Back to home"));
    await findButton("Send emergency alert");
    await findText("Announcements");
    // The unsaved alert isn't open and doesn't remind; after an unsaved "All clear" the earlier one still is.
    const open = failed("record") === allClear;
    if (open) await findText("Today's alert is still open");
    if (!failed("notice")) await findText(message);
    says("Today's alert is still open", open);
    if (failed("notice") && failed("record")) says(message, false);
  });
});

describeServer("emergency alerts on a staff Home", () => {
  it("lead only on the day they were sent", async () => {
    onTestFinished(() => setNow(FAKE_SCHOOL_NOW));
    const principal = fakeSchool(DEMO.principal).client;
    const alert = { template: "custom", test: false } as const;
    setNow("2026-12-08T15:00:00Z");
    await principal.alerts.send({ ...alert, message: "Yesterday the power went out." });
    setNow(FAKE_SCHOOL_NOW);
    await principal.alerts.send({ ...alert, message: "Today the water is off." });

    await renderApp("/", DEMO.teacher);
    await findText("What the school told families today.");
    await findText("Today the water is off.");
    expect(queryText("Yesterday the power went out.")).toBe(false);
  });
});
