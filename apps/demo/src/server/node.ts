// Stands in for Node's built-in modules and the packages that reach other computers (email, push,
// S3), none of which exist in a browser (vite.config.ts). Files and outside calls are off in the
// demo, so anything here that is called refuses.
/* oxlint-disable typescript/no-extraneous-class -- the server only names, constructs or tests for these */
const refuse = (): never => {
  throw new Error("The demo doesn't do this.");
};

// node:fs, node:fs/promises, node:os, node:path, node:stream
export const createReadStream = refuse;
export const mkdir = refuse;
export const mkdtemp = refuse;
export const readFile = refuse;
export const readFileSync = refuse;
export const readdir = refuse;
export const rename = refuse;
export const rm = refuse;
export const stat = refuse;
export const writeFile = refuse;
export const tmpdir = () => "/tmp";
export const dirname = (path: string) => path;
export const join = (...parts: string[]) => parts.join("/");
export class Readable {
  static fromWeb = refuse;
  static toWeb = refuse;
}

// node:dns, node:http, node:https, node:net: webhooks. A test delivery shows as failed, never sent.
export const lookup = refuse;
export const request = () => ({
  on(event: string, listener: (error: Error) => void) {
    if (event === "error") queueMicrotask(() => listener(new Error("The demo sends nothing.")));
    return this;
  },
  end() {},
});
export const isIP = (host: string) =>
  /^\d+(\.\d+){3}$/.test(host) ? 4 : host.includes(":") ? 6 : 0;
export class BlockList {
  addAddress() {}
  addRange() {}
  addSubnet() {}
  check() {
    return false;
  }
}

// nodemailer, web-push
export const createTransport = refuse;
export const sendNotification = refuse;

// @aws-sdk/client-s3
export class DeleteObjectCommand {}
export class GetObjectCommand {}
export class ListObjectsV2Command {}
export class NoSuchKey extends Error {}
export class PutObjectCommand {}
export class S3Client {}
export class S3ServiceException extends Error {}

// ./pdf-text.ts reads uploaded PDFs on a Node thread.
export class PdfTimeout extends Error {}
export const pdfText = async () => "";
