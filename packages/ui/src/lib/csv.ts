// CSV files people open in a spreadsheet: the grade export and the attendance register.

/**
 * One quoted cell. A cell starting with = + - @, a tab or a carriage return gets a leading quote, so
 * a title or reason like "=HYPERLINK(…)" shows as text instead of running as a formula (OWASP CSV
 * injection).
 */
export function csvCell(value: string | number) {
  const text = String(value);
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** Rows as a CSV file's text, with Windows line ends as spreadsheets expect. */
export const toCsv = (rows: (string | number)[][]) =>
  rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
