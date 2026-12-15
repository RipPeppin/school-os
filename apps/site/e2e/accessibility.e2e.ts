import { existsSync, readdirSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** Phone, tablet, small laptop, desktop: the same widths as apps/web/e2e/layout.e2e.ts. */
const widths = [375, 768, 1024, 1440];

/** WCAG 2.2 A and AA, as far as axe can tell. */
const wcag = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Every built page, read from dist/, so a new page is checked without editing this file. */
const dist = new URL("../dist/", import.meta.url);
const pages = (existsSync(dist) ? readdirSync(dist, { recursive: true, encoding: "utf8" }) : [])
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => file.endsWith(".html"))
  // trailingSlash "always" (astro.config.mjs): features/index.html is served at /features/.
  .map((file) => `/${file.replace(/(^|\/)index\.html$/, "$1")}`)
  .sort();

test("dist/ has pages", () => {
  expect(pages, "no .html in apps/site/dist: run `pnpm --filter @school-os/site build`").toContain(
    "/",
  );
});

for (const path of pages) {
  test(path, async ({ page }, info) => {
    const dark = info.project.use.colorScheme === "dark";
    await page.goto(path);
    // The theme boot script (ThemeBoot.astro) must follow prefers-color-scheme, or the dark run checks light.
    const html = expect(page.locator("html"), `<html> class in a ${dark ? "dark" : "light"} run`);
    await (dark ? html : html.not).toHaveClass(/(^|\s)dark(\s|$)/);

    const problems: string[] = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() =>
        document.getAnimations().every((a) => !(a instanceof CSSTransition)),
      );
      const { scrollWidth, clientWidth } = await page.evaluate(() => {
        const doc = document.documentElement;
        return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth };
      });
      if (scrollWidth > clientWidth) {
        problems.push(
          `${width}px: scrolls sideways (${scrollWidth}px content in ${clientWidth}px)`,
        );
      }
      const { violations } = await new AxeBuilder({ page }).withTags(wcag).analyze();
      for (const v of violations) {
        // With axe's data (measured colours and ratio for contrast), so a CI-only failure explains itself.
        const nodes = v.nodes.map(
          (n) => `${n.target.join(" ")} ${JSON.stringify(n.any[0]?.data ?? null)}`,
        );
        problems.push(`${width}px: ${v.impact} ${v.id}: ${v.help} (${nodes.join(", ")})`);
      }
    }
    expect(problems).toEqual([]);
  });
}
