// What the server does after an upload: viewable, smaller copies. Settings were picked with sweep.ts and
// sweep-docs.ts. shortcut: runs inline and trusts the input; production needs a queue, limits and a sandbox.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import * as mupdf from "mupdf";
import sharp from "sharp";

export type Derivative = { kind: "view" | "thumb" | "poster"; ext: string; bytes: Uint8Array };

const CONTAINER = process.env.GOTENBERG_CONTAINER ?? "bench-gotenberg-a";
const GOTENBERG = process.env.GOTENBERG_URL ?? "http://localhost:3101";
export const PDF_DPI = 150;
export const PDF_JPEG = 80;

function run(cmd: string, args: string[], input?: Uint8Array): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const child = execFile(cmd, args, { encoding: "buffer", maxBuffer: 512e6 }, (error, stdout, stderr) =>
      error ? fail(new Error(`${cmd}: ${stderr.toString().slice(-800)}`)) : ok(stdout),
    );
    // A dead child reports through the callback; without this its closed pipe crashes the process.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

/** qpdf from the Gotenberg image (Apache-2.0): object streams, max Flate, linearised for page-1-first. */
export const linearise = (pdf: Uint8Array) =>
  run(
    "docker",
    ["exec", "-i", CONTAINER, "sh", "-c",
      'd=$(mktemp -d) && cat > $d/in && qpdf --warning-exit-0 --linearize --object-streams=generate --recompress-flate --compression-level=9 $d/in $d/out && cat $d/out; s=$?; rm -rf $d; exit $s'],
    pdf,
  );

/** Downsamples and re-encodes the raster images inside a PDF; text and vectors are untouched. */
export async function shrinkImages(pdf: Uint8Array, dpi = PDF_DPI, quality = PDF_JPEG): Promise<Uint8Array> {
  const doc = new mupdf.PDFDocument(pdf);
  // No image needs more pixels than the longest page at `dpi`. shortcut: a small placement keeps
  // more than it needs; measure each image's placed size if real files make that matter.
  let longest = 0;
  for (let i = 0; i < doc.countPages(); i++) {
    const [x0, y0, x1, y1] = doc.loadPage(i).getBounds();
    longest = Math.max(longest, x1 - x0, y1 - y0);
  }
  const cap = Math.round((longest / 72) * dpi);
  for (let i = 1; i < doc.countObjects(); i++) {
    const ref = doc.newIndirect(i);
    if (!ref.isStream() || ref.get("Subtype").toString() !== "/Image") continue;
    if (!ref.get("ImageMask").isNull() || !ref.get("Mask").isNull() || !ref.get("Decode").isNull()) continue;
    if (ref.get("BitsPerComponent").asNumber() !== 8) continue;
    const before = ref.readRawStream().asUint8Array().length;
    let source: Uint8Array;
    if (ref.get("Filter").toString() === "/DCTDecode") source = ref.readRawStream().asUint8Array().slice();
    else {
      const pixmap = doc.loadImage(ref).toPixmap();
      if (pixmap.getNumberOfComponents() > 3) continue;
      source = pixmap.asPNG();
    }
    const meta = await sharp(source).metadata();
    if (meta.channels !== 1 && meta.channels !== 3) continue;
    const resized = sharp(source).resize({ width: cap, height: cap, fit: "inside", withoutEnlargement: true });
    const grey = meta.channels === 1;
    const { data, info } = await (grey ? resized.toColourspace("b-w") : resized)
      .jpeg({ quality, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    if (data.length >= before * 0.9) continue;
    ref.put("Width", info.width);
    ref.put("Height", info.height);
    ref.put("ColorSpace", doc.newName(grey ? "DeviceGray" : "DeviceRGB"));
    ref.delete("DecodeParms");
    ref.put("Filter", doc.newName("DCTDecode"));
    ref.writeRawStream(data);
  }
  return doc.saveToBuffer("garbage=compact,compress").asUint8Array().slice();
}

export async function officeToPdf(name: string, bytes: Uint8Array, fields: Record<string, string>): Promise<Uint8Array> {
  const form = new FormData();
  form.set("files", new Blob([new Uint8Array(bytes)]), name);
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  const res = await fetch(`${GOTENBERG}/forms/libreoffice/convert`, { method: "POST", body: form });
  if (!res.ok) throw new Error(`Gotenberg ${res.status}: ${await res.text()}`);
  return new Uint8Array(await res.arrayBuffer());
}

export const officeFields = (name: string): Record<string, string> => ({
  reduceImageResolution: "true",
  maxImageResolution: String(PDF_DPI),
  quality: String(PDF_JPEG),
  // One page per sheet, so a wide gradebook is not cut into column strips.
  ...(name.endsWith(".xlsx") ? { singlePageSheets: "true" } : {}),
});

async function image(name: string, bytes: Uint8Array): Promise<Derivative[]> {
  // rotate() applies the EXIF orientation; sharp then drops all metadata, including GPS.
  const base = () => sharp(bytes, { limitInputPixels: 100e6 }).rotate();
  const view = base().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true });
  // Flat screenshots are smaller lossless; photos are smaller as AVIF.
  const png = name.endsWith(".png");
  return [
    { kind: "view", ext: png ? "webp" : "avif", bytes: await (png ? view.webp({ lossless: true }) : view.avif({ quality: 60 })).toBuffer() },
    { kind: "thumb", ext: "webp", bytes: await base().resize({ width: 320, height: 320, fit: "inside" }).webp({ quality: 70 }).toBuffer() },
  ];
}

export async function inTemp<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "bench-a-"));
  try {
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export const VIDEO_ARGS = {
  h264: ["-c:v", "libx264", "-preset", "medium", "-crf", "23", "-profile:v", "high", "-pix_fmt", "yuv420p"],
  av1: ["-c:v", "libsvtav1", "-preset", "8", "-crf", "35", "-pix_fmt", "yuv420p"],
};

/** 720p on the short edge (never upscaled), at most 30 fps, metadata stripped, index at the front. */
export const transcode = (input: string, output: string, codec: keyof typeof VIDEO_ARGS) =>
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", input,
    "-vf", "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)'", "-fpsmax", "30",
    ...VIDEO_ARGS[codec], "-c:a", "aac", "-b:a", "96k", "-map_metadata", "-1", "-movflags", "+faststart", output]);

const video = (bytes: Uint8Array) =>
  inTemp(async (dir): Promise<Derivative[]> => {
    const input = join(dir, "in.mp4");
    const out = join(dir, "out.mp4");
    const frame = join(dir, "poster.png");
    await writeFile(input, bytes);
    await transcode(input, out, "h264");
    await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", "1", "-i", out, "-frames:v", "1", frame]);
    return [
      { kind: "view", ext: "mp4", bytes: await readFile(out) },
      { kind: "poster", ext: "webp", bytes: await sharp(await readFile(frame)).webp({ quality: 75 }).toBuffer() },
    ];
  });

export async function convert(name: string, bytes: Uint8Array): Promise<Derivative[]> {
  const ext = extname(name);
  if (ext === ".jpg" || ext === ".png") return image(name, bytes);
  if (ext === ".mp4") return video(bytes);
  let pdf: Uint8Array;
  if (ext === ".pdf") pdf = await shrinkImages(bytes);
  else pdf = await officeToPdf(name, bytes, officeFields(name));
  const view = await linearise(pdf);
  // An already-small PDF can grow; then the upload itself is the copy to view.
  return [{ kind: "view", ext: "pdf", bytes: ext === ".pdf" && view.length >= bytes.length ? bytes : view }];
}
