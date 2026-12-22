/** Saves text as a CSV file in the browser's downloads. */
export function downloadCsv(name: string, csv: string) {
  // The byte-order mark tells Excel the file is UTF-8, or it garbles Arabic.
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
