import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
GlobalWorkerOptions.workerSrc = "/dist/pdf.worker.min.mjs";
export default async (el, url) => {
  const data = await (await fetch(url)).arrayBuffer();
  const doc = await getDocument({ data, isEvalSupported: false }).promise;
  const page = await doc.getPage(1);
  const width = el.clientWidth;
  const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * devicePixelRatio });
  const canvas = el.appendChild(document.createElement("canvas"));
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  canvas.style.width = `${width}px`;
  // shortcut: page 1 only and no text layer; the real viewer needs both (screen readers).
  await page.render({ canvas, viewport }).promise;
};
