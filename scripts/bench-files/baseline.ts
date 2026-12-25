// Today's storage (apps/server/src/storage.ts): its allowed types, 10 MB, stored as uploaded under a fresh key.
// Staff Hub's media screen shows images and plays audio and video in the app; every other file is a link
// that opens in the browser's own viewer.
import { randomUUID } from "node:crypto";
import { ALLOWED_TYPES, MAX_FILE_BYTES, sniff } from "../../apps/server/src/storage.ts";
import type { Pipeline } from "./run.ts";

export default {
  name: "baseline",
  upload: async ({ bytes, type }) => {
    if (!ALLOWED_TYPES.has(type) || !sniff(bytes.subarray(0, 512), type))
      return { kind: "rejected", reason: "type" };
    if (bytes.byteLength > MAX_FILE_BYTES) return { kind: "rejected", reason: "over 10 MB" };
    return {
      kind: "stored",
      stored: [{ key: randomUUID(), bytes: bytes.byteLength }],
      firstViewBytes: bytes.byteLength,
      view: /^(image|audio|video)\//.test(type) ? "in-app" : "browser-tab",
    };
  },
} satisfies Pipeline;
