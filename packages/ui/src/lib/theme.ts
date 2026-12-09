/**
 * Theme seeds: the few bounded values a school (or later a class or person) may choose (ADR 0013).
 * tokens.css turns each seed into full token values; `pnpm check:ui` proves every allowed value
 * passes contrast in both themes. To add a seed: add it here, read it in tokens.css, and add it
 * to the sweep in scripts/check-contrast.mjs.
 */
export interface ThemeSeeds {
  /** OKLCH hue, 0–360, of the accent colour. Every value passes contrast. */
  accentHue: number;
}

/** Writes theme seeds onto an element, so the tokens under it follow the theme. */
export function applyTheme(element: HTMLElement, seeds: ThemeSeeds) {
  element.style.setProperty("--brand-hue", String(seeds.accentHue)); // design-system-allow: the one writer of theme seeds
}
