// Parse untrusted text-layer PDFs off the request thread. Never render embedded content,
// run scripts or send files to another service. A scan simply yields no searchable text.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const LIMIT = 256_000;
export class PdfTimeout extends Error {}

if (!isMainThread && parentPort && workerData instanceof Uint8Array) {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(workerData);
  try {
    const text = pdf.numPages <= 100 ? (await extractText(pdf, { mergePages: true })).text : "";
    parentPort.postMessage(text.slice(0, LIMIT));
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export function pdfText(bytes: ArrayBuffer, timeoutMs = 4000): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: new Uint8Array(bytes),
      transferList: [bytes],
      env: {},
      execArgv: [],
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16 },
    });
    // Malformed, encrypted and over-budget files remain usable by filename. Drop parser
    // diagnostics because they can include bytes from the document.
    worker.stdout.resume();
    worker.stderr.resume();
    const timeout = setTimeout(() => {
      reject(new PdfTimeout("PDF text extraction timed out"));
      void worker.terminate();
    }, timeoutMs);
    worker.once("message", (text: unknown) => resolve(typeof text === "string" ? text : ""));
    worker.once("error", () => resolve(""));
    worker.once("exit", () => {
      clearTimeout(timeout);
      resolve("");
    });
  });
}
