// Stands in for node:crypto (vite.config.ts), as far as apps/server uses it. Web Crypto only hashes
// asynchronously, so the hashes come from @noble/hashes, which Better Auth already brings.
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { Bytes } from "./globals.ts";

type Data = string | Uint8Array;
const bytes = (data: Data) => (typeof data === "string" ? new TextEncoder().encode(data) : data);

type Encoding = "hex" | "base64" | "base64url";
function hashing(hash: { update: (data: Uint8Array) => unknown; digest: () => Uint8Array }) {
  const chain = {
    update: (data: Data) => {
      hash.update(bytes(data));
      return chain;
    },
    digest: (encoding: Encoding) => new Bytes(hash.digest()).toString(encoding),
  };
  return chain;
}

export const createHash = (_algorithm: "sha256") => hashing(sha256.create());
export const createHmac = (_algorithm: "sha256", key: Data) =>
  hashing(hmac.create(sha256, bytes(key)));
export const randomBytes = (size: number) => crypto.getRandomValues(new Bytes(size));
export const randomUUID = () => crypto.randomUUID();
export const timingSafeEqual = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);
