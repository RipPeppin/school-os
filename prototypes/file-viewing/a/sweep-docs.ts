// Picks PDF settings: size and page-1 SSIM against an untouched render (PDFs: the upload itself;
// Office files: LibreOffice's own export with no downsampling and lossless images).
import { readFileSync } from "node:fs";
import * as mupdf from "mupdf";
import { linearise, officeFields, officeToPdf, shrinkImages } from "./convert.ts";
import { ssim } from "./ssim.ts";

/** Page rendered `width` px wide: 1170 is an iPhone 13 screen's physical width. */
export function render(pdf: Uint8Array, page = 0, width = 1170): Uint8Array {
  const p = new mupdf.PDFDocument(pdf).loadPage(page);
  const [x0, , x1] = p.getBounds();
  const k = width / (x1 - x0);
  return p.toPixmap(mupdf.Matrix.scale(k, k), mupdf.ColorSpace.DeviceRGB, false).asPNG().slice();
}
export const pageCount = (pdf: Uint8Array) => new mupdf.PDFDocument(pdf).countPages();

export async function reference(name: string, bytes: Uint8Array): Promise<Uint8Array> {
  if (name.endsWith(".pdf")) return bytes;
  const sheets: Record<string, string> = name.endsWith(".xlsx") ? { singlePageSheets: "true" } : {};
  return officeToPdf(name, bytes, { ...sheets, losslessImageCompression: "true" });
}

if (import.meta.main) {
  const corpus = `${import.meta.dirname}/../../../scripts/bench-files/.corpus`;
  const rows = [];
  for (const name of ["worksheet.docx", "lesson-slides.pptx", "gradebook.xlsx", "scanned-letter.pdf", "reading-text.pdf"]) {
    const bytes = readFileSync(`${corpus}/${name}`);
    const ref = await reference(name, bytes);
    const pages = pageCount(ref);
    const settings = name.endsWith(".xlsx") ? [[150, 80]] : name.endsWith(".pdf") ? [[100, 70], [150, 60], [150, 80], [200, 75]] : [[75, 80], [150, 60], [150, 80], [300, 80]];
    for (const [dpi = 150, q = 80] of settings) {
      const t = performance.now();
      const pdf = name.endsWith(".pdf")
        ? await shrinkImages(bytes, dpi, q)
        : await officeToPdf(name, bytes, { ...officeFields(name), maxImageResolution: String(dpi), quality: String(q) });
      const out = await linearise(pdf);
      const ms = Math.round(performance.now() - t);
      // shortcut: SSIM on the first two pages only; page 2 catches photo pages in the slides.
      const scores = [];
      for (let p = 0; p < Math.min(2, pages); p++) scores.push(await ssim(render(ref, p), render(out, p)));
      rows.push({ name, dpi, q, refKB: Math.round(ref.length / 1000), KB: Math.round(out.length / 1000), pages: `${pageCount(out)}/${pages}`, ssim: scores.map((s) => s.toFixed(3)).join(" "), ms });
    }
  }
  console.table(rows);
}
