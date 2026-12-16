// pnpm verify:screen --route <path> --as <personId>: opens one screen in a real browser as each fake
// person and fails on a console error, a crash, a 5xx or a page with nothing below its header. Steps:
// .claude/skills/verify-school-os/SKILL.md. --all opens every route in the feature map as each person in
// its Allowed and Blocked columns, plus the empty cases below (CI runs it). Without --url it starts
// `pnpm dev:agent` and stops it at the end.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium, root, screenReady, signInAs, startApp } from "./app-browser.mjs";
import { mapVisits } from "./feature-map.mjs";

const USAGE = `Usage: pnpm verify:screen --route <path> --as <personId> [--as <personId>]
  [--lang en|ar] [--viewport desktop|phone] [--screenshot <file.png>] [--url <baseUrl>] [--json]
       pnpm verify:screen --all [--lang en|ar] [--viewport desktop|phone] [--url <baseUrl>] [--json]
Routes and people: docs/agents/feature-map.md`;
const VIEWPORTS = { desktop: { width: 1440, height: 900 }, phone: { width: 375, height: 812 } };

const usage = (message) => {
  console.error(`verify:screen: ${message}\n${USAGE}`);
  process.exit(2);
};

function readOptions() {
  try {
    return parseArgs({
      options: {
        route: { type: "string" },
        as: { type: "string", multiple: true, default: [] },
        lang: { type: "string", default: "en" },
        viewport: { type: "string", default: "desktop" },
        screenshot: { type: "string" },
        url: { type: "string" },
        json: { type: "boolean", default: false },
        all: { type: "boolean", default: false },
      },
    }).values;
  } catch (error) {
    return usage(error.message);
  }
}
const options = readOptions();
const people = options.as.flatMap((ids) => ids.split(",")).filter(Boolean);
if (options.all) {
  if (options.route || people.length || options.screenshot)
    usage("--all takes no --route, --as or --screenshot.");
} else {
  if (!options.route) usage("--route is missing.");
  if (people.length === 0) usage("--as is missing.");
}
if (!["en", "ar"].includes(options.lang)) usage("--lang is en or ar.");
if (!Object.hasOwn(VIEWPORTS, options.viewport)) usage("--viewport is desktop or phone.");

// Git Bash on Windows rewrites `/calendar` to `C:/Program Files/Git/calendar`; undo it.
const clean = (path) => path.replace(/^[A-Z]:\/.*?\/Git\//i, "/").replace(/^(?!\/)/, "/");
const visits = options.all
  ? mapVisits(readFileSync(resolve(root, "docs/agents/feature-map.md"), "utf8"))
  : people.map((person) => ({ path: clean(options.route), person }));

/** Opens the screen at `path` as one person and reports what the browser saw. */
async function visit(browser, base, { path: route, person }) {
  const context = await browser.newContext({ viewport: VIEWPORTS[options.viewport] });
  try {
    return await look(context, base, route, person);
  } finally {
    await context.close().catch(() => {});
  }
}

async function look(context, base, route, person) {
  await signInAs(context, person, options.lang);

  const page = await context.newPage();
  const errors = [];
  const refused = [];
  let signedInAs = Promise.resolve();
  page.on("pageerror", (error) => errors.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    // The browser logs every 4xx and 5xx this way too; `response` below reports those with a URL.
    if (message.type() !== "error" || message.text().startsWith("Failed to load resource")) return;
    errors.push(`console: ${message.text()}`);
  });
  page.on("response", (response) => {
    const line = `${response.status()} ${new URL(response.url()).pathname}`;
    if (response.status() >= 500) errors.push(`http: ${line}`);
    // A 4xx is how the server turns away a person who may not see something, so it isn't a failure.
    else if (response.status() >= 400) refused.push(line);
    else if (new URL(response.url()).pathname === "/rpc/core/me") {
      signedInAs = response.json().then(
        (body) => body.json.person.id,
        () => undefined,
      );
    }
  });

  const document = await page.goto(new URL(route, base).href);
  const main = page.getByRole("main");
  const heading = main.getByRole("heading").first();
  try {
    await screenReady(page);
  } catch (error) {
    errors.push(`not ready: ${error.message.split("\n")[0]}`);
  }

  // The app falls back to the demo teacher when it can't sign the person in, which would pass a
  // privacy check without testing it.
  const actual = await signedInAs;
  if (actual !== person) errors.push(`signed in as ${actual ?? "no one"}, not ${person}`);

  // Every screen says something below its heading, class tabs and breadcrumb, even to a person it
  // turns away: an empty list says so, a refusal says why.
  const empty =
    (await main.count()) > 0 &&
    (await main.first().evaluate((el) => {
      const rest = el.cloneNode(true);
      for (const part of rest.querySelectorAll("header, nav, h1, h2, h3, h4, h5, h6"))
        part.remove();
      return (
        !rest.textContent.trim() && !rest.querySelector("input, select, textarea, button, img")
      );
    }));
  if (empty) errors.push("empty: nothing below the page's header");

  const out = resolve(root, "test-results/verify-screen");
  mkdirSync(out, { recursive: true });
  const name = options.all ? `${route.replace(/\W+/g, "_")}-${person}` : person;
  const snapshot = resolve(out, `${name}.yml`);
  writeFileSync(snapshot, await page.locator("body").ariaSnapshot());
  let screenshot;
  if (options.screenshot) {
    const ext = extname(options.screenshot) || ".png";
    const stem = options.screenshot.slice(0, -extname(options.screenshot).length || undefined);
    screenshot = resolve(`${stem}${visits.length > 1 ? `-${person}` : ""}${ext}`);
    await page.screenshot({ path: screenshot });
  }
  const result = {
    route,
    as: person,
    url: page.url(),
    status: document?.status(),
    title: await page.title(),
    heading: (await heading.count()) ? await heading.innerText() : null,
    // A refused screen keeps its heading, so its first words say whether the person got in.
    text: (await main.count())
      ? (await main.first().innerText()).replace(/\s+/g, " ").slice(0, 500)
      : "",
    errors,
    refused: [...new Set(refused)],
    snapshot,
    screenshot,
  };
  return result;
}

let failed = false;
try {
  const base = options.url ?? (await startApp());
  const browser = await chromium.launch();
  try {
    // The first page compiles the app on a dev server; after that, a few people at a time.
    // One page that crashes fails its own visit, not the whole run.
    const attempt = (one) =>
      visit(browser, base, one).catch((error) => ({
        route: one.path,
        as: one.person,
        url: one.path,
        heading: null,
        text: "",
        errors: [`crashed: ${error.message.split("\n")[0]}`],
        refused: [],
        snapshot: "",
      }));
    const results = [];
    // Printed as each visit ends, so a long --all run shows its progress.
    const report = (r) => {
      results.push(r);
      if (options.json) return;
      console.log(`${r.errors.length ? "FAIL" : "ok"}  ${r.as}  ${r.url}  "${r.heading}"`);
      // --all makes 150 visits: only a failure needs its details.
      if (options.all && !r.errors.length) return;
      console.log(`  text: ${r.text}`);
      for (const line of r.errors) console.log(`  ${line}`);
      for (const line of r.refused) console.log(`  refused: ${line}`);
      console.log(`  snapshot: ${r.snapshot}`);
      if (r.screenshot) console.log(`  screenshot: ${r.screenshot}`);
    };
    report(await attempt(visits[0]));
    const queue = visits.slice(1);
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) report(await attempt(next));
    };
    await Promise.all(Array.from({ length: options.all ? 4 : 1 }, worker));
    failed = results.some((result) => result.errors.length > 0);
    if (options.json) console.log(JSON.stringify({ ok: !failed, results }, null, 2));
    else if (options.all) {
      const bad = results.filter((r) => r.errors.length).length;
      console.log(`${results.length} visits, ${bad} failed`);
    }
  } finally {
    await browser.close();
  }
} catch (error) {
  console.error(`verify:screen: ${error.message}`);
  failed = true;
}
// `dev:agent` is still running, so end here instead of waiting for it.
process.exit(failed ? 1 : 0);
