import type { Page } from "@playwright/test";

/**
 * A slow device draws late: every frame callback waits 150 ms. A cancelled one never runs, as in a real
 * browser: without that, a dialog closed within those 150 ms still froze the whole page (issue 980).
 */
export const slowFrames = (page: Page) =>
  page.addInitScript(() => {
    window.requestAnimationFrame = (f) => window.setTimeout(() => f(performance.now()), 150);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  });
