import { read, utils } from "xlsx";
// Cells go in with textContent only, never sheet_to_html: the workbook is untrusted.
export default async (el, url) => {
  const book = read(await (await fetch(url)).arrayBuffer(), { sheetRows: 1000 });
  const sheet = book.Sheets[book.SheetNames[0]];
  const table = el.appendChild(document.createElement("table"));
  table.createCaption().textContent = book.SheetNames[0];
  for (const row of utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "" })) {
    const tr = table.insertRow();
    for (const cell of row) tr.insertCell().textContent = cell;
  }
};
