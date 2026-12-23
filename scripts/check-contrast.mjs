#!/usr/bin/env node
// Check WCAG contrast for every token pair in light (:root) and dark (.dark) themes.
// Usage: node check-contrast.mjs <tokens.css> [more.css ...]
// Text pairs need 4.5:1 (WCAG 1.4.3); input and ring need 3:1 against background (WCAG 1.4.11).
// shortcut: reads only plain `:root { }` and `.dark { }` blocks with hex or oklch() values;
// adapt the selectors for [data-theme] or light-dark() setups.
import fs from "node:fs";

const files = process.argv.slice(2);
if (!files.length) {
  console.error("Usage: node check-contrast.mjs <tokens.css> [more.css ...]");
  process.exit(2);
}
const css = files
  .map((f) => fs.readFileSync(f, "utf8"))
  .join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

function collect(selectorPattern) {
  const vars = {};
  for (const block of css.matchAll(
    new RegExp(`(?:^|[}\\s])${selectorPattern}\\s*\\{([^{}]*)\\}`, "g"),
  ))
    for (const [, name, value] of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))
      vars[name] = value.trim();
  return vars;
}

const base = { light: collect(":root") };
base.dark = { ...base.light, ...collect("\\.dark") };
// school-os: a school's accent hue is a theme seed (ADR 0013). Prove every allowed value passes,
// so no school can pick a failing one. BRAND_HUE=165 checks one hue and prints every pair.
const hues = process.env.BRAND_HUE
  ? [process.env.BRAND_HUE]
  : [base.light["--brand-hue"], ...Array.from({ length: 360 }, (_, h) => String(h))];

function resolve(vars, value, depth = 0) {
  if (depth > 20) throw new Error(`var() cycle near ${value}`);
  const m = value.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/);
  // school-os: also resolve var() inside a value, e.g. oklch(0.48 0.14 var(--brand-hue))
  if (!m)
    return value.includes("var(")
      ? value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, n) => resolve(vars, `var(${n})`, depth + 1))
      : value;
  const next = vars[m[1]] ?? m[2];
  if (next == null) throw new Error(`undefined ${m[1]}`);
  return resolve(vars, next.trim(), depth + 1);
}

// Returns [r, g, b] in linear sRGB 0..1, or null for alpha/unsupported values.
function toLinearRgb(value) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  let m = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
    return [0, 2, 4].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
  }
  m = value.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+%?))?\s*\)$/i);
  if (!m) return null;
  if (m[5] && !["1", "100%"].includes(m[5])) return null;
  const L = m[2] ? m[1] / 100 : +m[1];
  const C = +m[3];
  const h = (m[4] * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ].map((c) => Math.min(1, Math.max(0, c)));
}

const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function ratio(fg, bg) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function pairs(vars) {
  const out =
    vars["--foreground"] && vars["--background"] ? [["--foreground", "--background", 4.5]] : [];
  for (const name of Object.keys(vars))
    if (name.endsWith("-foreground")) {
      const surface = name.slice(0, -"-foreground".length);
      if (vars[surface]) out.push([name, surface, 4.5]);
    }
  // school-os: --paper is the public website's page background, so text and links must read on it too.
  for (const surface of ["--background", "--card", "--paper"])
    if (vars["--muted-foreground"] && vars[surface]) out.push(["--muted-foreground", surface, 4.5]);
  for (const ui of ["--input", "--ring"]) if (vars[ui]) out.push([ui, "--background", 3]);
  // school-os: class tints are text on cards and the page; primary is link text (4.5:1), which also covers the selected toggle (3:1).
  for (const name of Object.keys(vars))
    if (/^--tint-[a-z]+$/.test(name))
      for (const surface of ["--background", "--card"]) out.push([name, surface, 4.5]);
  for (const surface of ["--background", "--card", "--paper"])
    if (vars["--primary"] && vars[surface]) out.push(["--primary", surface, 4.5]);
  // school-os: chat bubbles hold links and small gray text.
  for (const surface of ["--own-message", "--muted"])
    for (const text of ["--primary", "--muted-foreground"])
      if (vars[text] && vars[surface]) out.push([text, surface, 4.5]);
  return out;
}

let failures = 0;
hues.forEach((hue, i) => {
  // Print every pair for the first hue (the default); for the sweep, print only failures.
  const verbose = i === 0;
  const label = hues.length > 1 && !verbose ? ` (--brand-hue ${hue})` : "";
  for (const [theme, themeVars] of Object.entries(base)) {
    const vars = { ...themeVars, "--brand-hue": hue };
    for (const [fg, bg, min] of pairs(vars)) {
      const [a, b] = [fg, bg].map((n) => toLinearRgb(resolve(vars, vars[n])));
      if (!a || !b) {
        if (verbose)
          console.log(`SKIP  ${theme}: ${fg} on ${bg} (alpha or unsupported color; check by hand)`);
        continue;
      }
      const r = ratio(a, b);
      // WCAG thresholds are not rounded: 4.49 fails 4.5.
      const ok = r >= min;
      if (!ok) failures++;
      if (verbose || !ok)
        console.log(
          `${ok ? "PASS" : "FAIL"}  ${theme}: ${fg} on ${bg} ${r.toFixed(2)}:1 (needs ${min}:1)${label}`,
        );
    }
  }
});
if (hues.length > 1 && !failures) console.log(`PASS  every --brand-hue from 0 to 359`);
if (failures) {
  console.error(
    `\n${failures} token pair(s) below WCAG minimum. Adjust the primitive the token references, in both themes. If only some --brand-hue values fail, change the brand lightness or chroma in tokens.css; don't narrow the hue range.`,
  );
  process.exit(1);
}
