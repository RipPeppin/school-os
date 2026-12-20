/** The same folding as migration 0059. Keep word boundaries for phrase and prefix ranking. */
export function searchKey(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\p{M}ـ]/gu, "")
    .replace(/ٱ/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 1632))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** The palette and the server must agree where a quoted filter ends. */
export function searchTokens(query: string) {
  return (query.match(/(?:[^\s"]+|"[^"]*")+/gu) ?? []).map((token) => {
    const field = /^([a-z]+):(.*)$/i.exec(token);
    return {
      token,
      key: field?.[1]?.toLowerCase(),
      value: (field?.[2] ?? "").replace(/^"|"$/g, ""),
    };
  });
}
