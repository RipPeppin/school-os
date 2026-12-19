// One stored copy per upload, as small as it can be while still looking right. Every branch returns
// new bytes; the caller keeps the original when they are not smaller or when parsing fails.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync, zipSync } from "fflate";
import * as mupdf from "mupdf";
import sharp from "sharp";
import { ffmpeg } from "./ssim.ts";

const PHOTO_PX = 2048;
/** Images inside documents: enough for a projected slide or a page at 150 dpi. */
const DOC_PX = 1600;
const DOC_JPEG = 72;
const MAX_UNZIPPED = 300e6;

export async function photo(bytes: Uint8Array): Promise<Uint8Array> {
  // sharp drops EXIF (camera, GPS) and applies its orientation; its default pixel limit stops bombs.
  return sharp(bytes).rotate().resize(PHOTO_PX, PHOTO_PX, { fit: "inside", withoutEnlargement: true })
    .avif({ quality: 40 }).toBuffer();
}

export async function video(bytes: Uint8Array): Promise<Uint8Array> {
  const dir = await mkdtemp(join(tmpdir(), "lean-"));
  try {
    await writeFile(join(dir, "in.mp4"), bytes);
    // Short side at most 720, at most 30 fps, H.264 because every phone decodes it.
    ffmpeg("-protocol_whitelist", "file", "-i", join(dir, "in.mp4"),
      "-vf", "fps='min(30,source_fps)',scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)':flags=lanczos",
      "-c:v", "libx264", "-preset", "medium", "-crf", "30", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "96k", "-map_metadata", "-1", "-movflags", "+faststart", join(dir, "out.mp4"));
    return await readFile(join(dir, "out.mp4"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Same name and same format, so relationships and content types in the package stay valid. */
async function media(name: string, data: Uint8Array): Promise<Uint8Array> {
  const format = /\.jpe?g$/i.test(name) ? "jpeg" : /\.png$/i.test(name) ? "png" : null;
  if (!format) return data; // gif, emf, svg, video: left alone
  const image = sharp(data);
  const { orientation } = await image.metadata();
  const resized = image.resize(DOC_PX, DOC_PX, { fit: "inside", withoutEnlargement: true });
  const encoded = format === "jpeg"
    ? resized.jpeg({ quality: DOC_JPEG, mozjpeg: true })
    : resized.png({ compressionLevel: 9 });
  // Office reads the EXIF orientation, so it must survive.
  const out = await (orientation ? encoded.withMetadata({ orientation }) : encoded).toBuffer();
  return out.length < data.length ? out : data;
}

export async function office(bytes: Uint8Array): Promise<Uint8Array> {
  let total = 0;
  const parts = unzipSync(bytes, {
    filter: (f) => {
      total += f.originalSize;
      if (total > MAX_UNZIPPED) throw new Error("unzips too large");
      return true;
    },
  });
  for (const [name, data] of Object.entries(parts)) {
    // oxlint-disable-next-line no-await-in-loop -- one image at a time caps memory
    if (/^(word|ppt|xl)\/media\//.test(name)) parts[name] = await media(name, data);
  }
  // Keeps entry order. A fixed date, or the same upload would hash differently on each run.
  return zipSync(parts, { level: 9, mtime: new Date(1980, 0, 2) });
}

export async function pdf(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = mupdf.Document.openDocument(bytes, "application/pdf").asPDF();
  if (!doc) throw new Error("not a pdf");
  for (let n = 1; n < doc.countObjects(); n++) {
    const ref = doc.newIndirect(n);
    if (!ref.isStream() || String(ref.get("Subtype")) !== "/Image") continue;
    // Masks and remapped samples would change meaning if re-encoded; 1-bit scans are already tiny.
    if (["SMask", "Mask", "ImageMask", "Decode"].some((k) => !ref.get(k).isNull())) continue;
    if (ref.get("BitsPerComponent").asNumber() !== 8) continue;
    const image = doc.loadImage(ref);
    let pixmap = image.toPixmap();
    const gray = pixmap.getNumberOfComponents() === 1;
    if (!gray) pixmap = pixmap.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, false);
    // oxlint-disable-next-line no-await-in-loop -- one image at a time caps memory
    const { data, info } = await sharp(pixmap.asPNG())
      .resize(DOC_PX, DOC_PX, { fit: "inside", withoutEnlargement: true })
      .toColourspace(gray ? "b-w" : "srgb")
      .jpeg({ quality: DOC_JPEG, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    if (data.length >= ref.readRawStream().length) continue;
    ref.writeRawStream(data);
    ref.put("Filter", doc.newName("DCTDecode"));
    ref.delete("DecodeParms");
    ref.put("Width", info.width);
    ref.put("Height", info.height);
    ref.put("ColorSpace", doc.newName(gray ? "DeviceGray" : "DeviceRGB"));
  }
  doc.getTrailer().delete("ID"); // random per save: it would change the key
  return doc.saveToBuffer("garbage=deduplicate,compress,objstms").asUint8Array().slice();
}
