// @vitest-environment happy-dom-server
// Emergency alerts on the screen (issue 734): what the sender reads when something goes wrong once
// the texts may be out, and which alerts lead a staff Home.
import { type Alert, AlertTemplate, type ApiClient } from "@school-os/contract";
import { clearDrafts } from "@school-os/ui/lib/drafts";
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
      await findText("We can't tell whether the alert you started on");
      await waitFor(() => !button.hasAttribute("disabled"), "the answer");
      expect(queryText("wasn't sent")).toBe(false);
    }
  });

  it("keeps saying it can't tell, on every step and after a later alert is sent, until it is dismissed", async () => {
    let lost = true;
    const client = withAlerts((real) => ({
      send: (async (input) => {
        if (lost && !input.test) throw new TypeError("Failed to fetch");
        return real.send(input);
      }) satisfies Send,
    }));
    const warned = () => queryText("We can't tell whether the alert you started on");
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
    expect(warned()).toBe(true);
    await click(await findButton("Write “All clear”"));
    await findButton("Review and send");
    expect(warned()).toBe(true);
    await click(await findButton("I've checked, hide this"));
    expect(warned()).toBe(false);
  });

  const lost = "We can't tell whether the alert you started on";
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

  it("says only that it can't tell about the first try once a retry after a refusal is sent", async () => {
    const school = fakeSchool(DEMO.principal);
    const button = await lostThenRefused(school);
    school.network.refuse = undefined;
    await click(button);
    await findText("Alert sent");
    await click(await findButton("Write “All clear”"));
    await findButton("Review and send");
    expect(queryText(lost)).toBe(true);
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
      for (const other of [
        "We can't tell whether the alert",
        "Please try again",
        "Something went wrong on our",
      ])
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
    expect(queryText("We can't tell whether the alert")).toBe(false);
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
      unsure: "We can't tell whether the alert",
    },
    {
      language: "ar" as const,
      next: "راجع وأرسل",
      send: /^أرسل إلى/,
      wait: "ما زال التنبيه يُرسل. قد يستغرق ذلك بضع دقائق.",
      title: "أُرسل التنبيه",
      delivered: "وصلت",
      unsure: "لا نعرف هل أُرسل التنبيه",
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
    await findText(lost);
    expect(queryText("The alert is still being sent.")).toBe(false);
    // Back online, nothing is sent again by itself and the warning stays.
    school.network.held = undefined;
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(queryText("The alert is still being sent.")).toBe(false);
    expect(queryText(lost)).toBe(true);
  });

  const unsure = "We can't tell whether the alert you started on";
  const sending = "The alert is still being sent.";
  const another = "Another alert still needs checking.";
  /** Resolves or rejects when the test says, standing in for the server's answer. */
  function slowSend(school = fakeSchool(DEMO.principal)) {
    let calls = 0;
    let settle = (_error?: unknown) => {};
    const answered = new Promise<void>((resolve, reject) => {
      settle = (error) => (error ? reject(error) : resolve());
    });
    answered.catch(() => {}); // It may come before anyone waits for it.
    const alerts = new Proxy(school.client.alerts, {
      get: (target, key) =>
        key === "send"
          ? ((async (input) => {
              calls++;
              const sent = await school.client.alerts.send(input);
              await answered;
              return sent;
            }) satisfies Send)
          : Reflect.get(target, key),
    });
    const client = new Proxy(school.client, {
      get: (target, key) => (key === "alerts" ? alerts : Reflect.get(target, key)),
    });
    return {
      client,
      answer: (error?: unknown) => act(async () => settle(error)),
      calls: () => calls,
    };
  }
  /** Sends a closure alert, then opens Home while it is still going out. */
  async function sendAndLeave(client: ApiClient) {
    const app = await renderApp("/alerts", { client });
    const next = await findButton("Review and send");
    await waitFor(() => !next.hasAttribute("disabled"), "the audience");
    await click(next);
    await click(await findButton(/^Send to \d+ phones$/));
    await findText(sending);
    await act(() => app.router.navigate({ to: "/" }));
    await findText("Announcements");
    return { ...app, back: () => act(() => app.router.navigate({ to: "/alerts" })) };
  }
  const enabled = async (name: string | RegExp) =>
    !(await findButton(name)).hasAttribute("disabled");

  it("offers no second send, and promises no report, to someone who leaves during a send and comes back", async () => {
    const { client, answer, calls } = slowSend();
    const { back } = await sendAndLeave(client);
    await back();
    await findText(unsure);
    expect(queryText(sending)).toBe(false);
    expect(queryText("I've checked, hide this")).toBe(false);
    expect(await enabled("Send a test to me")).toBe(false);
    await click(await findButton("Review and send"));
    const again = await findButton("Sending…");
    expect(again.hasAttribute("disabled")).toBe(true);
    await click(again);
    expect(calls()).toBe(1);
    await answer();
    await waitFor(() => !queryText(unsure), "the warning to go");
    expect(await enabled(/^Send to \d+ phones$/)).toBe(true);
  });

  it("warns someone who left before the answer was lost, until they dismiss it", async () => {
    const lostReply = slowSend();
    const lostApp = await sendAndLeave(lostReply.client);
    await lostReply.answer(new TypeError("Failed to fetch"));
    await lostApp.back();
    await findText(unsure);
    await click(await findButton("I've checked, hide this")); // Offered once nothing is being sent.
    expect(await enabled("Send a test to me")).toBe(true);
    expect(queryText(unsure)).toBe(false);
    expect(localStorage.length).toBe(0);
  });

  it("doesn't warn someone who left before the alert was refused", async () => {
    const school = fakeSchool(DEMO.principal);
    school.network.refuse = "alerts/send";
    const refusal = await school.client.alerts
      .send({ template: "closure", message: "Burst pipe.", test: false })
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    school.network.refuse = undefined;
    const refused = slowSend(school);
    const refusedApp = await sendAndLeave(refused.client);
    await refused.answer(refusal);
    await refusedApp.back();
    await findButton("Review and send");
    await waitFor(() => !queryText(unsure), "the warning to go");
    expect(localStorage.length).toBe(0);
  });

  it("warns a second tab without blocking it, keeps only the time, and follows the first tab", async () => {
    const first = slowSend();
    await sendAndLeave(first.client);
    // Another tab shares only the device's storage, not the first one's running send.
    const saved = Object.fromEntries(
      Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "").map((k) => [
        k,
        localStorage.getItem(k),
      ]),
    );
    expect(Object.keys(saved)).toEqual([
      expect.stringMatching(/^school-os:draft:staff-principal:alert-started:/),
    ]);
    expect(Object.values(saved)).toEqual([expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/)]);
    document.body.replaceChildren();
    const button = await review(fakeSchool(DEMO.principal).client);
    await findText(unsure);
    expect(queryText(sending)).toBe(false);
    expect(button.hasAttribute("disabled")).toBe(false);
    // The first tab gets its report; the browser tells this one that the marker went.
    await first.answer();
    await waitFor(() => localStorage.length === 0, "the marker to go");
    await act(async () => window.dispatchEvent(new Event("storage")));
    expect(queryText(unsure)).toBe(false);
  });

  it("after a reload, shows several one at a time, the latest first, and never trips over a damaged one", async () => {
    const { client } = fakeSchool(DEMO.principal);
    const { school } = await client.core.me();
    const key = `school-os:draft:staff-principal:alert-started:${school.id}`;
    localStorage.setItem(`${key}:not a time`, "x");
    await review(client);
    expect(queryText(unsure)).toBe(false);
    for (const day of ["08", "07"])
      localStorage.setItem(`${key}:2026-12-${day}T15:30:00.000Z:a`, `2026-12-${day}T15:30:00.000Z`);
    await act(async () => window.dispatchEvent(new Event("storage")));
    await findText(/We can't tell whether the alert you started on Tue, Dec 8 at /);
    expect(queryText(another)).toBe(false);
    await click(await findButton("I've checked, hide this"));
    await findText(
      /^Another alert still needs checking\. We can't tell .+ started on Mon, Dec 7 at /,
    );
    expect(queryText("Tue, Dec 8")).toBe(false);
    expect(localStorage.length).toBe(2);
    await click(await findButton("I've checked, hide this"));
    expect(queryText(unsure)).toBe(false);
    expect(localStorage.length).toBe(1); // Only the damaged one.
  });

  it("hides only the alert it names on the page that sent it, and keeps keyboard focus near the next", async () => {
    const school = fakeSchool(DEMO.principal);
    const { id } = (await school.client.core.me()).school;
    const button = await review(school.client);
    school.network.lost = "alerts/send";
    await click(button);
    await findText(unsure);
    const earlier = "2020-12-08T15:30:00.000Z";
    localStorage.setItem(
      `school-os:draft:staff-principal:alert-started:${id}:${earlier}:a`,
      earlier,
    );
    await act(async () => window.dispatchEvent(new Event("storage")));
    const hide = await findButton("I've checked, hide this");
    expect(queryText("Tue, Dec 8")).toBe(false);
    hide.focus();
    await click(hide);
    const next = await findText(
      /^Another alert still needs checking\. .+ started on Tue, Dec 8 at /,
    );
    expect(next.closest("[role=alert]")).not.toBeNull();
    expect(document.activeElement?.contains(next)).toBe(true);
    expect(document.activeElement?.contains(button)).toBe(false);
    // The second click of a double-click hides nothing.
    const checked = await findButton("I've checked, hide this");
    await act(async () =>
      checked.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 })),
    );
    expect(queryText("Tue, Dec 8")).toBe(true);
    await click(checked);
    expect(queryText(unsure)).toBe(false);
    expect(localStorage.length).toBe(0);
    expect(document.activeElement?.contains(button)).toBe(true);
  });

  /** Alert A from one tab, its reply held, then a second tab at its review step. */
  async function twoTabs() {
    const first = slowSend();
    await sendAndLeave(first.client);
    document.body.replaceChildren();
    const second = fakeSchool(DEMO.principal);
    return { first, second, button: await review(second.client) };
  }
  const stored = () => localStorage.length;

  it("still warns about an unanswered alert after another tab's alert is sent", async () => {
    const { first, button } = await twoTabs();
    await click(button);
    await findText("Alert sent");
    await findText(unsure);
    expect(stored()).toBe(1);
    await first.answer();
    await waitFor(() => stored() === 0, "the first alert's entry to go");
    expect(queryText(unsure)).toBe(false);
  });

  it("doesn't bring back an answered alert when another tab's alert is refused", async () => {
    const { first, second, button } = await twoTabs();
    let answer = () => {};
    second.network.held = new Promise<void>((resolve) => (answer = resolve));
    second.network.refuse = "alerts/send";
    await click(button);
    await findText(sending);
    expect(stored()).toBe(2);
    await first.answer();
    await waitFor(() => stored() === 1, "the first alert's entry to go");
    await act(async () => answer());
    await findText("The alert wasn't sent. Please try again.");
    expect(stored()).toBe(0);
    expect(queryText(unsure)).toBe(false);
  });

  it("stores nothing again when a reply is lost after another tab signed out", async () => {
    const school = fakeSchool(DEMO.principal);
    const button = await review(school.client);
    let answer = () => {};
    school.network.held = new Promise<void>((resolve) => (answer = resolve));
    school.network.lost = "alerts/send";
    await click(button);
    await findText(sending);
    expect(stored()).toBe(1);
    clearDrafts(localStorage); // What signing out does (lib/device.ts).
    await act(async () => answer());
    // The page that sent it still says so; the device keeps nothing.
    await findText(unsure);
    expect(stored()).toBe(0);
    await click(await findButton("I've checked, hide this"));
    await waitFor(() => !queryText(unsure), "the warning to go");
  });

  it("dismisses an earlier alert during a send, and still warns if that send's reply is lost", async () => {
    const school = fakeSchool(DEMO.principal);
    const button = await review(school.client);
    school.network.lost = "alerts/send";
    await click(button);
    await findText(unsure);
    let answer = () => {};
    school.network.held = new Promise<void>((resolve) => (answer = resolve));
    await waitFor(() => !button.hasAttribute("disabled"), "the first send to end");
    await click(button);
    await findText(sending);
    expect(stored()).toBe(2);
    await click(await findButton("I've checked, hide this"));
    expect(queryText(unsure)).toBe(false);
    expect(queryText(sending)).toBe(true);
    expect(stored()).toBe(1);
    await act(async () => answer());
    await findText(unsure);
    expect(stored()).toBe(1);
  });

  it("shows another sender nothing of the first one's alert", async () => {
    const school = fakeSchool(DEMO.principal);
    const { id: roleId } = await school.client.core.saveRole({
      name: "Alert senders",
      abilities: ["sendAlerts"],
      confirmed: true,
    });
    const scope = { kind: "school" } as const;
    const personId = (await school.client.core.teachers()).find((p) => p.id === DEMO.teacher)!.id;
    await school.client.core.giveRole({ roleId, personId, scope });
    onTestFinished(async () => {
      school.viewAs(DEMO.principal);
      await school.client.core.takeRole({ roleId, personId });
    });
    const { client, answer } = slowSend(school);
    const { queryClient, back } = await sendAndLeave(client);
    // As the View as switch does.
    const viewAs = async (id: string) => {
      school.viewAs(id);
      await act(() => queryClient.resetQueries());
    };
    await viewAs(personId);
    await back();
    const next = await findButton("Review and send");
    await waitFor(() => !next.hasAttribute("disabled"), "the audience");
    await click(next);
    expect(await enabled(/^Send to \d+ phones$/)).toBe(true);
    for (const text of [unsure, sending]) expect(queryText(text)).toBe(false);
    // The answer clears the principal's marker, not whoever is viewed when it arrives.
    expect(localStorage.length).toBe(1);
    await answer();
    await waitFor(() => localStorage.length === 0, "the marker to go");
  });

  it("still sends, and warns on the page that sent it, where the browser blocks storage", async () => {
    const setItem = vi.fn<() => void>(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const blocked = { getItem: () => null, setItem, removeItem() {}, key: () => null, length: 0 };
    vi.stubGlobal("localStorage", { ...blocked, clear() {} });
    onTestFinished(() => void vi.unstubAllGlobals());
    const school = fakeSchool(DEMO.principal);
    const button = await review(school.client);
    school.network.lost = "alerts/send";
    await click(button);
    await findText(unsure);
    expect(setItem).toHaveBeenCalled();
    school.network.lost = undefined;
    await click(button);
    await findText("Alert sent");
    expect(queryText(unsure)).toBe(false);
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
