import { renderAsync } from "docx-preview";
export default async (el, url) => {
  const file = await (await fetch(url)).arrayBuffer();
  // altChunks render author HTML in an iframe: off, the file is untrusted.
  await renderAsync(file, el, undefined, { renderAltChunks: false, useBase64URL: false });
  // docx pages are fixed width: scale them to the phone.
  const page = el.querySelector("section.docx");
  if (page) el.querySelector(".docx-wrapper").style.zoom = Math.min(1, el.clientWidth / (page.offsetWidth + 60));
  await Promise.all([...el.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
};
