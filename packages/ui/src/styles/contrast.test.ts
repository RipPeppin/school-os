// Contrast check for token pairs (ADR 0006): reads globals.css, resolves var() chains, measures WCAG 2 ratios.
// shortcut: covers the rail and class-tint pairs added with the app shell; extend PAIRS as tokens are added.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

function block(selector: string): Map<string, string> {
  const vars = new Map<string, string>();
  for (const m of css.matchAll(new RegExp(`(?:^|\\n)${selector} \\{([^}]*)\\}`, "g"))) {
    for (const [, name, value] of (m[1] ?? "").matchAll(/--([\w-]+):\s*([^;]+);/g)) {
      if (name && value) vars.set(name, value.trim());
    }
  }
  return vars;
}

const light = block(":root");
const dark = new Map([...light, ...block("\\.dark")]);

function resolve(vars: Map<string, string>, name: string): [number, number, number] {
  let value = vars.get(name);
  for (
    let ref = value?.match(/^var\(--([\w-]+)\)$/);
    ref;
    ref = value?.match(/^var\(--([\w-]+)\)$/)
  ) {
    value = vars.get(ref[1] ?? "");
  }
  const m = value?.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/);
  if (!m) throw new Error(`--${name} is not a plain oklch() value: ${value}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** OKLCH → relative luminance (Björn Ottosson's OKLab matrices, sRGB clamped). */
function luminance([l, c, h]: [number, number, number]): number {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const lc = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mc = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const sc = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
    -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
    -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc,
  ].map((v) => Math.min(1, Math.max(0, v)));
  // Linear sRGB straight to luminance; WCAG's gamma round-trip cancels out.
  return 0.2126 * (rgb[0] ?? 0) + 0.7152 * (rgb[1] ?? 0) + 0.0722 * (rgb[2] ?? 0);
}

function ratio(vars: Map<string, string>, fg: string, bg: string): number {
  const [x, y] = [luminance(resolve(vars, fg)), luminance(resolve(vars, bg))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const TINTS = ["blue", "teal", "green", "amber", "rose", "violet"];
// Class tints are used as text (class names) on cards and the page, so they need 4.5:1.
const PAIRS: [string, string][] = [
  ["rail-foreground", "rail"],
  ["rail-active-foreground", "rail-active"],
  ...TINTS.flatMap((t): [string, string][] => [
    [`tint-${t}`, "card"],
    [`tint-${t}`, "background"],
  ]),
];

describe("token pairs pass WCAG AA (4.5:1)", () => {
  for (const [theme, vars] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    for (const [fg, bg] of PAIRS) {
      it(`${theme}: --${fg} on --${bg}`, () => {
        expect(ratio(vars, fg, bg)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  // Non-text indicators need 3:1 (WCAG 1.4.11): the selected-toggle ring, focus ring and field borders.
  const INDICATORS: [string, string][] = [
    ["primary", "background"],
    ["primary", "card"],
    ["ring", "background"],
    ["input", "background"],
  ];
  for (const [theme, vars] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    for (const [fg, bg] of INDICATORS) {
      it(`${theme}: --${fg} on --${bg} (3:1)`, () => {
        expect(ratio(vars, fg, bg)).toBeGreaterThanOrEqual(3);
      });
    }
  }

  it("measures known values correctly", () => {
    const bw = new Map([
      ["w", "oklch(1 0 0)"],
      ["k", "oklch(0 0 0)"],
    ]);
    expect(ratio(bw, "w", "k")).toBeCloseTo(21, 1);
  });
});
