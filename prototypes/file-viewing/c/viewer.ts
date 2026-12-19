// The viewer: one stored file, rendered in the page with no preview objects and no conversion server.
// Each type loads only its own renderer. Sets data-painted on <body> when the first page/slide/frame is up.
const main = document.querySelector("main") as HTMLElement;
const file = new URLSearchParams(location.search).get("f") ?? "";
const url = `/store/${encodeURIComponent(file)}`;
const done = () =>
  requestAnimationFrame(() => requestAnimationFrame(() => (document.body.dataset.painted = "1")));
const data = async () => (await fetch(url)).arrayBuffer();
const fail = (e: unknown) => {
  main.textContent = "This file can't be shown here.";
  document.body.dataset.error = String(e);
};

async function show() {
  const ext = file.split(".").pop();
  if (ext === "avif" || ext === "jpg" || ext === "png") {
    const img = main.appendChild(document.createElement("img"));
    img.alt = file;
    img.src = url;
    await img.decode();
    done();
  } else if (ext === "mp4") {
    const v = main.appendChild(document.createElement("video"));
    Object.assign(v, { controls: true, playsInline: true, muted: true, preload: "metadata" });
    v.setAttribute("aria-label", file);
    v.onerror = () => fail(v.error?.message);
    // Media requests are invisible to DevTools byte counts: report what is buffered at the first frame.
    v.requestVideoFrameCallback(() => {
      document.body.dataset.fraction = String(v.buffered.length ? v.buffered.end(0) / v.duration : 0);
      done();
    });
    v.src = url + "#t=0.001"; // iOS paints no frame without a seek
  } else if (ext === "pdf") {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";
    // Range requests only, so page 1 of a long PDF does not wait for the rest.
    const doc = await pdfjs.getDocument({
      url, disableAutoFetch: true, disableStream: true, rangeChunkSize: 65536,
      standardFontDataUrl: "/fonts/", wasmUrl: "/wasm/",
    }).promise;
    const page = await doc.getPage(1);
    const width = main.clientWidth;
    const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * Math.min(devicePixelRatio, 2) });
    const canvas = main.appendChild(document.createElement("canvas"));
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.width = "100%";
    // A canvas is opaque to screen readers: the page's text goes beside it.
    await page.render({ canvas, viewport }).promise;
    const text = await page.getTextContent();
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", text.items.map((i) => ("str" in i ? i.str : "")).join(" ") || "Page 1 (no text layer)");
    done();
  } else if (ext === "docx") {
    const { renderAsync } = await import("docx-preview");
    await renderAsync(await data(), main, undefined, { inWrapper: false, ignoreWidth: true, ignoreHeight: true });
    await Promise.all([...main.querySelectorAll("img")].slice(0, 1).map((i) => i.decode()));
    done();
  } else if (ext === "pptx") {
    const { PptxViewer, RECOMMENDED_ZIP_LIMITS } = await import("@aiden0z/pptx-renderer");
    await PptxViewer.open(await data(), main, { zipLimits: RECOMMENDED_ZIP_LIMITS, listOptions: { windowed: true } });
    await Promise.all([...main.querySelectorAll("img")].slice(0, 1).map((i) => i.decode().catch(() => {})));
    done();
  } else if (ext === "xlsx") {
    const { default: read } = await import("read-excel-file/browser");
    const result = (await read(await data())) as unknown;
    // v9 returns every sheet as { sheet, data }; older versions returned the rows.
    const rows = (Array.isArray(result) && result[0] && "data" in (result[0] as object)
      ? (result as { data: unknown[][] }[])[0]?.data
      : (result as unknown[][])) ?? [];
    const table = main.appendChild(document.createElement("table"));
    for (const [r, row] of rows.slice(0, 200).entries()) {
      const tr = table.insertRow();
      for (const cell of row) {
        const td = tr.appendChild(document.createElement(r === 0 ? "th" : "td"));
        td.textContent = cell == null ? "" : String(cell);
      }
    }
    done();
  } else fail("type");
}
show().catch(fail);
