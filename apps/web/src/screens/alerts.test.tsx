// @vitest-environment happy-dom-server
// Emergency alerts on the screen (issue 734): what the sender reads when something goes wrong once
// the texts may be out, and which alerts lead a staff Home.
import type { Alert, ApiClient } from "@school-os/contract";
import { act } from "react";
import { expect, it, onTestFinished } from "vitest";
import { setNow } from "../../../server/src/clock.ts";
import { FAKE_SCHOOL_NOW } from "../../../server/src/test-databases.ts";
import {
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findText,
  queryText,
  renderApp,
  waitFor,
} from "../testing/app.tsx";

type Send = ApiClient["alerts"]["send"];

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
    await findText("Families don't see the alert in the app.");
    expect(queryText("Tell staff another way")).toBe(false);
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
