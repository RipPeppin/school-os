// @ts-check
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// The public website (issues 441 and 457). Static HTML on a Workers static-assets Worker (wrangler.jsonc).
// React components from @school-os/ui render to HTML at build time; only `client:` islands ship JS.
export default defineConfig({
  // Change this one line when the site moves to its own domain.
  site: "https://school-os-site.ayoub-abedrabbo.workers.dev",
  trailingSlash: "always",
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
});
