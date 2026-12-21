// Arabic/RTL fidelity, by eye: LibreOffice reference next to each in-browser renderer.
import { chromium, devices } from "playwright";
import { writeFile } from "node:fs/promises";
import { serve } from "./serve.mjs";
const web = await serve();
const browser = await chromium.launch({ channel: "msedge" });
const render = await browser.newPage();
await render.goto(`${web.url}/src/render.html`);
await render.waitForFunction("window.ready");
for (const [pdf, name] of [["/out/ar/arabic.pdf", "docx-ref"], ["/out/ar/p/arabic.pdf", "pptx-ref"]]) {
  const r = await render.evaluate((u) => window.render(u, 1, 800), pdf);
  await writeFile(`out/ar/${name}.png`, Buffer.from(r.png, "base64"));
}
for (const [v, file] of [["docx", "arabic.docx"], ["pptx", "arabic.pptx"], ["pptx2", "arabic.pptx"]]) {
  const page = await browser.newPage({ viewport: { width: 800, height: 900 } });
  await page.goto(`${web.url}/src/view.html?v=${v}&f=/out/ar/${file}`);
  await page.waitForFunction("window.painted || window.failed");
  await page.waitForTimeout(800);
  console.log(v, await page.evaluate("window.failed ?? 'ok'"));
  await page.screenshot({ path: `out/ar/${v}.png` });
}
await browser.close();
web.server.close();
