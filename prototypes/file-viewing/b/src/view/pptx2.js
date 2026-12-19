// Second renderer, only for the fidelity comparison.
import { PPTXViewer } from "pptxviewjs";
export default async (el, url) => {
  const canvas = el.appendChild(document.createElement("canvas"));
  const w = el.clientWidth;
  Object.assign(canvas.style, { width: `${w}px`, height: `${(w * 3) / 4}px` });
  canvas.width = w * devicePixelRatio;
  canvas.height = (canvas.width * 3) / 4;
  const viewer = new PPTXViewer({ canvas, slideSizeMode: "fit" });
  await viewer.loadFile(await (await fetch(url)).arrayBuffer());
  await viewer.render();
};
