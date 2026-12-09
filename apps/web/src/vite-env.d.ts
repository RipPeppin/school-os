/// <reference types="vite/client" />

type ThemePreference = "system" | "light" | "dark";

interface Window {
  /** Set by the boot script in index.html, the single source of truth for the theme. */
  __theme: { read(): ThemePreference; set(pref: ThemePreference): void };
}
