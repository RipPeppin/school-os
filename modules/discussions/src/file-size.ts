/** A file's size as "12 kB" or "1.4 MB", with Western digits in Arabic too. */
export function fileSize(bytes: number, language: string) {
  return new Intl.NumberFormat(language === "ar" ? "ar-u-nu-latn" : "en-US", {
    style: "unit",
    unit: bytes < 1024 * 1024 ? "kilobyte" : "megabyte",
    maximumFractionDigits: bytes < 1024 * 1024 ? 0 : 1,
  }).format(bytes < 1024 * 1024 ? bytes / 1024 : bytes / 1024 / 1024);
}
