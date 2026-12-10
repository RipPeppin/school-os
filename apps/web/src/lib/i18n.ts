import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";

import { ar } from "../locales/ar.ts";
import { en } from "../locales/en.ts";

const i18n = createInstance();

export const languages = [
  { code: "en", label: "English" },
  { code: "ar", label: "العربية" },
] as const;
export type Language = (typeof languages)[number]["code"];

const KEY = "language";

/** This device's last language, if any. The school's list decides whether it is used (shell.tsx). */
export function storedLanguage(): string | undefined {
  try {
    return localStorage.getItem(KEY) ?? undefined;
  } catch {
    // Storage can be blocked.
    return undefined;
  }
}

/** Keeps `<html lang dir>` in step with the language, so layouts flip for Arabic. */
function applyDocumentLanguage(lng: string) {
  document.documentElement.lang = lng;
  document.documentElement.dir = i18n.dir(lng);
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ar: { translation: ar } },
  // English until the school loads; the shell then picks from the school's languages.
  lng: storedLanguage() === "ar" ? "ar" : "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});
applyDocumentLanguage(i18n.language);
i18n.on("languageChanged", applyDocumentLanguage);

/** Remembers a language the person picked on this device. Fallbacks aren't saved, so they never pose as a choice. */
export function storeLanguage(lng: Language) {
  try {
    localStorage.setItem(KEY, lng);
  } catch {
    // Not saved; the account's language still applies after reload.
  }
}

export default i18n;
