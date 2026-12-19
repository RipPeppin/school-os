// Today's storage (apps/server/src/storage.ts): its allowed types, 10 MB, stored as uploaded under a fresh key.
// A link to the file navigates the browser to it, so PDFs, images and media open in the browser's own viewer.
import { randomUUID } from "node:crypto";
import { MAX_FILE_BYTES, sniff } from "../../apps/server/src/storage.ts";
import type { Pipeline } from "./run.ts";

export default {
  name: "baseline",
  upload: async ({ bytes, type }) => {
    if (!sniff(bytes.subarray(0, 512), type)) return { kind: "rejected", reason: "type" };
    if (bytes.byteLength > MAX_FILE_BYTES) return { kind: "rejected", reason: "over 10 MB" };
    return {
      kind: "stored",
      stored: [{ key: randomUUID(), bytes: bytes.byteLength }],
      firstViewBytes: bytes.byteLength,
      view: "browser-tab",
    };
  },
} satisfies Pipeline;
