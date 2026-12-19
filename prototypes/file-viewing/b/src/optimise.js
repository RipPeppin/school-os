// Runs in the uploader's browser: shrink a file before it leaves the device.
import { PDFDocument, PDFName, PDFRawStream, PDFNumber } from "pdf-lib";
import JSZip from "jszip";
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS } from "mediabunny";

const MAX_SIDE = 2048;

async function reencode(blob, type, quality, maxSide = MAX_SIDE) {
  const bitmap = await createImageBitmap(blob); // applies EXIF orientation
  const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * k), Math.round(bitmap.height * k));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { blob: await canvas.convertToBlob({ type, quality }), width: canvas.width, height: canvas.height };
}

async function video(blob, o) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const conversion = await Conversion.init({
    input, output,
    video: { width: 1280, height: 720, fit: "contain", codec: o.codec, bitrate: o.bitrate, frameRate: 30, keyFrameInterval: 2, forceTranscode: true, hardwareAcceleration: o.hardwareAcceleration },
    audio: { codec: "aac", bitrate: 96_000, forceTranscode: true },
  });
  if (!conversion.isValid || conversion.discardedTracks.length) throw new Error("cannot convert every track");
  await conversion.execute();
  return new Blob([output.target.buffer], { type: "video/mp4" });
}

// Office files are zips: shrink the photos, keep name and format so every reference still works.
async function office(blob, o) {
  const zip = await JSZip.loadAsync(blob);
  for (const name of Object.keys(zip.files)) {
    const ext = /^(?:word|ppt|xl)\/media\/.+\.(jpe?g|png)$/i.exec(name)?.[1]?.toLowerCase();
    if (!ext) continue;
    const before = await zip.file(name).async("blob");
    const after = (await reencode(before, ext === "png" ? "image/png" : "image/jpeg", o.quality)).blob;
    if (after.size < before.size) zip.file(name, after);
  }
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 9 } });
}

// Re-encode the JPEG photos inside a PDF. Anything unusual (CMYK, masks, filter chains) is left alone.
async function pdf(blob, o) {
  const doc = await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false });
  const key = (s) => PDFName.of(s);
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    const space = d.get(key("ColorSpace"));
    if (d.get(key("Subtype")) !== key("Image") || d.get(key("Filter"))?.toString().replace(/[[\] ]/g, "") !== "/DCTDecode") continue;
    if (space !== key("DeviceRGB") || d.get(key("Decode")) || d.get(key("ImageMask"))) continue;
    const small = await reencode(new Blob([obj.contents], { type: "image/jpeg" }), "image/jpeg", o.quality);
    if (small.blob.size >= obj.contents.length) continue;
    const bytes = new Uint8Array(await small.blob.arrayBuffer());
    d.set(key("Width"), PDFNumber.of(small.width));
    d.set(key("Height"), PDFNumber.of(small.height));
    d.set(key("Filter"), key("DCTDecode"));
    d.delete(key("DecodeParms"));
    d.set(key("Length"), PDFNumber.of(bytes.length));
    doc.context.assign(ref, PDFRawStream.of(d, bytes));
  }
  return new Blob([await doc.save()], { type: "application/pdf" });
}

export const DEFAULTS = { image: { quality: 0.8 }, video: { codec: "avc", bitrate: 1_200_000 }, office: { quality: 0.8 }, pdf: { quality: 0.65 } };

window.optimise = async (id, ext, options) => {
  const original = await (await fetch(`/in/${id}`)).blob();
  const o = { ...DEFAULTS, ...options };
  const started = performance.now();
  let out = original, outExt = ext;
  if (ext === "jpg" || ext === "png") {
    out = (await reencode(original, "image/webp", o.image.quality)).blob;
    outExt = "webp";
  } else if (ext === "mp4") out = await video(original, o.video);
  else if (ext === "docx" || ext === "pptx" || ext === "xlsx") out = await office(original, o.office);
  else if (ext === "pdf") out = await pdf(original, o.pdf);
  if (out.size >= original.size) { out = original; outExt = ext; }
  const ms = performance.now() - started;
  await fetch(`/out/${id}`, { method: "POST", body: out });
  return { ext: outExt, ms: Math.round(ms) };
};
window.ready = true;
