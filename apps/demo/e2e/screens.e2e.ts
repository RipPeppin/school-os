// Every screen in docs/agents/feature-map.md, as each person it names, on the demo's server: the
// check `pnpm verify:screen --all` makes of the real one. It finds what a browser can't run.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { mapVisits, nothingBelowHeader } from "../../../scripts/feature-map.ts";
import { openDemo, outsideRequests } from "./open.ts";

const visits = mapVisits(
  readFileSync(new URL("../../../docs/agents/feature-map.md", import.meta.url), "utf8"),
);
const PARTS = 8;

for (let part = 0; part < PARTS; part++)
  test(`feature map, part ${part + 1} of ${PARTS}`, async ({ page }) => {
    test.setTimeout(180_000);
    const outside = outsideRequests(page);
    const errors: string[] = [];
    let at = "";
    page.on("pageerror", (error) => errors.push(`${at}: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`${at}: ${message.text()}`);
    });
    await openDemo(page);
    // Failures the app hides from the console: the server's own answers.
    let signedInAs: string | undefined;
    await page.exposeFunction("answered", (status: number, path: string, body: string) => {
      if (status >= 500) errors.push(`${at}: ${status} ${path}`);
      if (status === 200 && path === "/rpc/core/me")
        signedInAs = /"person":\{"id":"([^"]+)"/.exec(body)?.[1];
    });
    await page.evaluate(() => {
      const host = window.schoolOsDemo;
      if (!host) throw new Error("The demo isn't running.");
      const { call } = host;
      const answered: unknown = Reflect.get(window, "answered");
      host.call = async (request) => {
        const answer = await call(request);
        if (typeof answered === "function") {
          const me = request.path === "/rpc/core/me";
          answered(answer.status, request.path, me ? new TextDecoder().decode(answer.body) : "");
        }
        return answer;
      };
    });

    for (const { path, person } of visits.filter((_, i) => i % PARTS === part)) {
      at = `${person} ${path}`;
      signedInAs = undefined;
      const url = new URL(path, "http://localhost:4392");
      url.searchParams.set("as", person);
      url.searchParams.set("demo-frame", "");
      const frame = page.frames()[1];
      if (!frame) throw new Error("The app's frame is gone.");
      await frame.goto(url.href);
      const main = frame.getByRole("main");
      await main
        .getByRole("heading")
        .or(main.getByRole("alert"))
        .first()
        .waitFor({ timeout: 15_000 })
        .catch(() => errors.push(`${at}: not ready`));
      await frame.waitForFunction(() => !document.querySelector('[data-slot="skeleton"]'));
      if (signedInAs !== person) errors.push(`${at}: signed in as ${signedInAs ?? "no one"}`);
      // A screen can show its header before its data: give it 5 seconds to fill, as verify:screen does.
      await expect
        .poll(
          async () => (await main.count()) > 0 && (await main.first().evaluate(nothingBelowHeader)),
          { timeout: 5000 },
        )
        .toBe(false)
        .catch(() => errors.push(`${at}: empty`));
    }
    expect(errors).toEqual([]);
    expect(outside).toEqual([]);
  });
