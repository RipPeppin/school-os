import type { Language, School } from "./schemas.ts";

/**
 * The language to show: the first choice the school offers, else the school's default.
 * Pass choices in priority order, such as the account's saved language, then this device's.
 */
export function schoolLanguage(
  school: Pick<School, "languages" | "defaultLanguage">,
  ...choices: (string | undefined)[]
): Language {
  for (const choice of choices) {
    const offered = school.languages.find((l) => l === choice);
    if (offered) return offered;
  }
  return school.defaultLanguage;
}
