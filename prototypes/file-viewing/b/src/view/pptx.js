import { PptxViewer, RECOMMENDED_ZIP_LIMITS } from "@aiden0z/pptx-renderer";
export default async (el, url) => {
  const file = await (await fetch(url)).arrayBuffer();
  await PptxViewer.open(file, el, { zipLimits: RECOMMENDED_ZIP_LIMITS, lazySlides: true, lazyMedia: true, pdfjs: false,
    listOptions: { windowed: true, initialSlides: 1, batchSize: 2 } });
  await new Promise((r) => setTimeout(r, 0));
  for (let i = 0; i < 200 && !el.querySelector("img, image"); i++) await new Promise((r) => setTimeout(r, 10));
  await Promise.all([...el.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
};
