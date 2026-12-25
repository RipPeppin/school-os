// The app in a real browser, shared by `pnpm verify:screen` and `pnpm screenshots`.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));

// Playwright is the web app's dependency, not the root's.
const require = createRequire(new URL("../apps/web/package.json", import.meta.url));
export const { chromium } = (await import(pathToFileURL(require.resolve("@playwright/test")).href))
  .default;

/** Starts `dev:agent` on a freshly seeded fake school and resolves with its URL. It stops its own
 * server when this process ends. */
export function startApp() {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("dev-agent.mjs", import.meta.url))],
    {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  process.on("exit", () => child.kill());
  return new Promise((done, fail) => {
    const log = [];
    const read = (line) => {
      log.push(line);
      const ready = /^dev:agent ready: (\S+)/.exec(line);
      if (ready) done(ready[1]);
    };
    createInterface({ input: child.stdout }).on("line", read);
    createInterface({ input: child.stderr }).on("line", read);
    child.once("exit", () => fail(new Error(`dev:agent stopped:\n${log.slice(-15).join("\n")}`)));
  });
}

/** Makes every page of the context sign in as `person`, in `lang` and, if given, `theme`. */
export async function signInAs(context, person, lang, theme) {
  // The app signs itself in as the stored View as person (apps/web/src/main.tsx).
  await context.addInitScript(
    ([viewer, language, scheme]) => {
      localStorage.setItem("view-as", viewer);
      localStorage.setItem("language", language);
      // Read by the theme boot script in apps/web/index.html.
      if (scheme) localStorage.setItem("theme", scheme);
    },
    [person, lang, theme],
  );
}

/** Resolves once the screen has its heading (or refusal), no skeletons and no requests in flight. */
export async function screenReady(page) {
  const main = page.getByRole("main");
  // A refused screen can be an alert with no heading.
  await main.getByRole("heading").or(main.getByRole("alert")).first().waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-slot="skeleton"]'));
  await page.waitForLoadState("networkidle");
}
