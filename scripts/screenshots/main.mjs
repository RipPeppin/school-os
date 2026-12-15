// `pnpm screenshots`: makes every app screenshot in docs/images/screenshots/ from a freshly seeded fake
// school, as WebP. The screens and file names are in ./shots.ts; see docs/development.md#screenshots.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, root, screenReady, signInAs, startApp } from "../app-browser.mjs";
import { CLOCK, SHOTS } from "./shots.ts";

const OUT = resolve(root, "docs/images/screenshots");
// Lossy WebP at this quality keeps text sharp at a fraction of a PNG's size.
const QUALITY = 0.85;

/** Opens one screen as its person and returns a PNG of the viewport. */
async function capture(browser, base, shot) {
  const context = await browser.newContext({
    viewport: shot.viewport,
    deviceScaleFactor: shot.scale,
    locale: "en-US",
    timezoneId: CLOCK.timeZone,
    colorScheme: shot.theme,
    reducedMotion: "reduce",
  });
  try {
    // Every "today", "due tomorrow" and "5 minutes ago" reads this fixed time, so two runs match.
    await context.clock.setFixedTime(new Date(CLOCK.at));
    await signInAs(context, shot.as, "en", shot.theme);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const me = page.waitForResponse((r) => new URL(r.url()).pathname === "/rpc/core/me");
    await page.goto(new URL(shot.route, base).href);
    // The app falls back to the demo teacher when it can't sign the person in.
    const person = await (await me).json().then((body) => body.json.person.id);
    if (person !== shot.as) throw new Error(`signed in as ${person}, not ${shot.as}`);
    await screenReady(page);
    // Let charts and fonts finish drawing.
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    if (errors.length) throw new Error(errors.join("\n"));
    return await page.screenshot({ animations: "disabled", caret: "hide" });
  } finally {
    await context.close();
  }
}

/** Encodes a PNG as WebP with Chromium's own encoder, so this needs no image library. */
async function toWebp(page, png) {
  const dataUrl = await page.evaluate(
    async ([base64, quality]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", quality);
    },
    [png.toString("base64"), QUALITY],
  );
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

let failed = false;
try {
  const base = await startApp();
  const browser = await chromium.launch();
  try {
    const encoder = await browser.newPage();
    mkdirSync(OUT, { recursive: true });
    let total = 0;
    for (const shot of SHOTS) {
      const webp = await toWebp(encoder, await capture(browser, base, shot));
      writeFileSync(resolve(OUT, shot.file), webp);
      total += webp.length;
      console.log(
        `ok  ${shot.file}  ${Math.round(webp.length / 1024)} KB  (${shot.as} ${shot.route})`,
      );
    }
    console.log(`screenshots: ${SHOTS.length} files, ${Math.round(total / 1024)} KB in ${OUT}`);
  } finally {
    await browser.close();
  }
} catch (error) {
  console.error(`screenshots: ${error.message}`);
  failed = true;
}
// `dev:agent` is still running, so end here instead of waiting for it.
process.exit(failed ? 1 : 0);
