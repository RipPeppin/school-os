// Local disk always runs. The S3 case needs an S3-compatible bucket: set S3_BUCKET (and S3_ENDPOINT,
// AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY for MinIO or R2).
import { mkdir, mkdtemp, readdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  createStorage,
  type FileStorage,
  FileRejected,
  MAX_FILE_BYTES,
  sniff,
  requestedBytes,
  OutsideFile,
} from "./storage.ts";

const text = (s: string) => new TextEncoder().encode(s);
const pdf = text("%PDF-1.7 fake report card");
const stream = (body: Uint8Array) => new Blob([new Uint8Array(body)]).stream();
const read = async (body: ReadableStream<Uint8Array> | undefined) =>
  new TextDecoder().decode(await new Response(body).arrayBuffer());

describe("sniff", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  it("finds the real type from the first bytes", () => {
    expect(sniff(pdf, "image/png")).toBe("application/pdf");
    expect(sniff(png, "image/png")).toBe("image/png");
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg")).toBe("image/jpeg");
    expect(sniff(text("RIFF\0\0\0\0WEBPVP8 "), "image/webp")).toBe("image/webp");
    expect(sniff(text("name,grade\nAmina,A\n"), "text/csv")).toBe("text/csv");
  });
  it("refuses pages, SVG and programs whatever type they claim", () => {
    expect(sniff(text("<!doctype html><p>hi"), "text/plain")).toBeUndefined();
    expect(sniff(text("  <svg onload=alert(1)>"), "text/plain")).toBeUndefined();
    expect(sniff(text("notes\n<script>x</script>"), "text/csv")).toBeUndefined();
    expect(sniff(text("<html>"), "image/png")).toBeUndefined();
    expect(sniff(text("MZ\x90\0\x03\0"), "text/plain")).toBeUndefined();
    expect(sniff(text("just words"), "application/pdf")).toBeUndefined();
  });
});

function behavesLikeStorage(make: () => Promise<FileStorage>) {
  it("downloads what was uploaded, scoped to the school, under an extension from its real type", async () => {
    const storage = await make();
    const { key } = await storage.put("school-a", { type: "application/pdf", body: stream(pdf) });
    expect(key).toMatch(/^[0-9a-f-]{36}\.pdf$/);
    const file = await storage.get("school-a", key);
    expect(file?.type).toBe("application/pdf");
    expect(file?.size).toBe(pdf.byteLength);
    expect(await read(file?.body)).toBe("%PDF-1.7 fake report card");
    expect(await storage.get("school-b", key)).toBeUndefined();
    expect(await storage.list("school-a")).toContain(key);
  });

  it("streams a bounded range, the remaining bytes or a suffix for media players", async () => {
    const storage = await make();
    const { key } = await storage.put("school-a", { type: "application/pdf", body: stream(pdf) });
    const get = (value: string) => storage.get("school-a", key, requestedBytes(value));
    const first = await get("bytes=0-3");
    expect(first?.contentRange).toBe(`bytes 0-3/${pdf.length}`);
    expect(first?.size).toBe(4);
    expect(await read(first?.body)).toBe("%PDF");
    expect(await read((await get("bytes=9-"))?.body)).toBe("fake report card");
    expect(await read((await get("bytes=-4"))?.body)).toBe("card");
    expect(await read((await get("bytes=21-100"))?.body)).toBe("card");
    expect(requestedBytes("bytes=5-7,11-12")).toBeUndefined();
    expect(requestedBytes("bytes=-")).toBeUndefined();
    await expect(get("bytes=100-")).rejects.toBeInstanceOf(OutsideFile);
  });
  it("refuses files that are too large or of an unsafe type, and stores nothing", async () => {
    const storage = await make();
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    big.set(pdf);
    await expect(
      storage.put("school-a", { type: "application/pdf", body: stream(big) }),
    ).rejects.toThrow(/too large/);
    await expect(storage.put("school-a", { type: "text/html", body: stream(pdf) })).rejects.toThrow(
      FileRejected,
    );
    await expect(
      storage.put("school-a", { type: "text/plain", body: stream(text("<html>x</html>")) }),
    ).rejects.toThrow(FileRejected);
    expect(await storage.list("school-z")).toEqual([]);
  });

  it("finds no file for keys that try to leave the school's folder", async () => {
    const storage = await make();
    expect(await storage.get("school-a", "../school-b/x")).toBeUndefined();
  });
}

describe("local disk storage", () => {
  const dirs: string[] = [];
  afterAll(() => Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true }))));
  const fresh = async () => {
    const dir = await mkdtemp(join(tmpdir(), "school-os-files-"));
    dirs.push(dir);
    return { dir, storage: createStorage({ FILE_STORAGE_DIR: dir }) };
  };
  behavesLikeStorage(async () => (await fresh()).storage);

  it("leaves no partial file when an upload is refused halfway", async () => {
    const { dir, storage } = await fresh();
    // 1 MB chunks after a PDF header, so writing starts before the limit is passed.
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull: (c) => {
        c.enqueue(sent === 0 ? pdf : new Uint8Array(1024 * 1024));
        sent += 1;
      },
    });
    await expect(storage.put("school-a", { type: "application/pdf", body })).rejects.toThrow(
      /too large/,
    );
    expect(sent).toBeGreaterThan(10);
    expect(await storage.list("school-a")).toEqual([]);
    // Refused before or during the write: either no temporary folder yet, or an empty one.
    expect(await readdir(join(dir, ".tmp")).catch(() => [])).toEqual([]);
  });

  it("lists only files older than a time, for prune-files", async () => {
    const { dir, storage } = await fresh();
    const { key: old } = await storage.put("school-a", { type: "text/plain", body: stream(pdf) });
    const { key: recent } = await storage.put("school-a", {
      type: "text/plain",
      body: stream(text("new")),
    });
    const lastWeek = new Date(Date.now() - 7 * 24 * 3600_000);
    await utimes(join(dir, "school-a", old), lastWeek, lastWeek);
    const yesterday = new Date(Date.now() - 24 * 3600_000);
    expect(await storage.list("school-a", yesterday)).toEqual([old]);
    expect(await storage.list("school-a")).toEqual([old, recent].toSorted());
  });

  it("reports a disk failure instead of a missing file", async () => {
    const { dir, storage } = await fresh();
    const { key } = await storage.put("school-a", { type: "application/pdf", body: stream(pdf) });
    // A folder where the type should be: reading it fails, which must not look like "no such file".
    await rm(join(dir, "school-a", `${key}.type`));
    await mkdir(join(dir, "school-a", `${key}.type`));
    await expect(storage.get("school-a", key)).rejects.toMatchObject({ code: "EISDIR" });
  });
});

// oxlint-disable-next-line no-restricted-properties -- S3 is optional; CI has no bucket, so skipping is correct here.
describe.skipIf(!process.env["S3_BUCKET"])("S3-compatible storage", () => {
  behavesLikeStorage(async () => createStorage(process.env));
});
