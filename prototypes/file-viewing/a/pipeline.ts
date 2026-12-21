// Variant A: the server converts. Brief's default: Office uploads are kept beside their PDF; images,
// PDFs and video keep only the converted copy. keep-originals.ts and drop-originals.ts change that.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { Pipeline } from "../../../scripts/bench-files/run.ts";
import { convert } from "./convert.ts";

const measured = `${import.meta.dirname}/measurements.json`;
/** What the viewer fetched before painting, from measure.ts. */
const firstView = (name: string): number | undefined =>
  existsSync(measured) ? JSON.parse(readFileSync(measured, "utf8")).files[name]?.firstViewBytes : undefined;

export const variant = (pipelineName: string, keep: (name: string) => boolean): Pipeline => ({
  name: pipelineName,
  upload: async ({ name, bytes }) => {
    const made = await convert(name, bytes);
    const view = made.find((d) => d.kind === "view");
    if (!view) return { kind: "rejected", reason: "no viewable copy" };
    const stored = made.map((d) => ({ key: randomUUID(), bytes: d.bytes.byteLength }));
    if (keep(name) && view.bytes !== bytes) stored.push({ key: randomUUID(), bytes: bytes.byteLength });
    const poster = made.find((d) => d.kind === "poster");
    const first = firstView(name) ?? (poster ?? view).bytes.byteLength;
    return { kind: "stored", stored, firstViewBytes: first, view: "in-app" };
  },
});

export default variant("a-server-converts", (name) => /\.(docx|pptx|xlsx)$/.test(name));
