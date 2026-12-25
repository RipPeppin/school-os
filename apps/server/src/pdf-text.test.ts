import { expect, it } from "vitest";
import { pdfText } from "./pdf-text.ts";

const bytes = (value: string) => new TextEncoder().encode(value).buffer;

it("extracts a searchable text layer locally and tolerates a damaged PDF", async () => {
  // Minimal generated single-page document, including byte offsets for the cross-reference table.
  const stream = "BT /F1 12 Tf 30 100 Td (School map reading exercise) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 240] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  for (const [i, body] of objects.entries()) {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += String(i + 1) + " 0 obj\n" + body + "\nendobj\n";
  }
  pdf += xref + "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + pdf.length + "\n%%EOF";
  expect(await pdfText(bytes(pdf))).toContain("School map reading exercise");
  await expect(pdfText(bytes(pdf), 1)).rejects.toThrow("timed out");
  expect(await pdfText(bytes("%PDF-1.7 damaged"))).toBe("");
}, 12_000);
