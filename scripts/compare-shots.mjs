// pnpm compare:shots: puts a before and an after screenshot side by side in one PNG, with a red box
// around what changed, so the owner sees the difference without opening two pictures. When to use it:
// docs/working-with-agents.md#a-new-feature-explain-it-and-show-it.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { chromium } from "./app-browser.mjs";

const USAGE = `Usage: pnpm compare:shots --before <file.png> --after <file.png> --out <file.png>
  --box x,y,width,height [--box ...] [--before-box x,y,width,height ...] [--crop x,y,width,height]
--box marks the change in the after picture, --before-box the same place in the before picture.
--crop keeps only that part of both. All numbers are pixels of the original pictures.`;

const usage = (message) => {
  console.error(`compare:shots: ${message}\n${USAGE}`);
  process.exit(2);
};

const area = (text) => {
  const [x, y, width, height] = text.split(",").map(Number);
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
    usage(`"${text}" is not x,y,width,height.`);
  return { x, y, width, height };
};

function readOptions() {
  try {
    return parseArgs({
      options: {
        before: { type: "string" },
        after: { type: "string" },
        out: { type: "string" },
        box: { type: "string", multiple: true, default: [] },
        "before-box": { type: "string", multiple: true, default: [] },
        crop: { type: "string" },
      },
    }).values;
  } catch (error) {
    return usage(error.message);
  }
}
const options = readOptions();
if (!options.before || !options.after || !options.out)
  usage("--before, --after and --out are needed.");
if (!options.box.length) usage("--box is missing: mark what changed.");
const crop = options.crop && area(options.crop);

function side(label, file, boxes) {
  const png = readFileSync(file);
  // A PNG keeps its width and height at fixed places in its header.
  const whole = { x: 0, y: 0, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
  const view = crop || whole;
  const inside = (a, b) =>
    a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;
  if (!inside(view, whole))
    usage(`--crop is outside ${file} (${whole.width} by ${whole.height} pixels).`);
  const marks = boxes.map(area).map((box) => {
    if (!inside(box, view))
      usage(`the box ${Object.values(box).join(",")} is outside what ${file} shows.`);
    return `<i style="left:${box.x - view.x}px;top:${box.y - view.y}px;width:${box.width}px;height:${box.height}px"></i>`;
  });
  return `<figure><figcaption>${label}</figcaption><div style="width:${view.width}px;height:${view.height}px">
    <img src="data:image/png;base64,${png.toString("base64")}" style="left:${-view.x}px;top:${-view.y}px">${marks.join("")}</div></figure>`;
}

const html = `<style>
  body { margin: 0; display: inline-flex; gap: 24px; padding: 16px; background: white; font: bold 28px sans-serif }
  figure { margin: 0 } figcaption { margin-bottom: 8px }
  div { position: relative; overflow: hidden; outline: 1px solid gray }
  img, i { position: absolute } i { box-sizing: border-box; border: 4px solid red; border-radius: 6px }
</style>${side("Before", options.before, options["before-box"])}${side("After", options.after, options.box)}`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(html);
  await page.locator("body").screenshot({ path: options.out });
  console.log(options.out);
} finally {
  await browser.close();
}
