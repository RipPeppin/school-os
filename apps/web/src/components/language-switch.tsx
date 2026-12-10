import { LanguagesIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { buttonVariants } from "@school-os/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@school-os/ui/components/dropdown-menu";

import { languages, storeLanguage } from "../lib/i18n.ts";
import { useMe, useSetLanguage } from "../core/hooks.ts";

/** Lists the languages the school offers; hidden when it offers only one. */
export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  const save = useSetLanguage();
  const offered = useMe().school.languages;
  const choices = languages.filter((l) => offered.includes(l.code));
  if (choices.length < 2) return null;
  const current = choices.find((l) => l.code === i18n.language) ?? choices[0];
  if (!current) return null;
  return (
    <DropdownMenu>
      {/* The name includes the visible label, so voice control can say "English" (WCAG 2.5.3). */}
      <DropdownMenuTrigger className={buttonVariants({ variant: "ghost", size: "sm" })}>
        <LanguagesIcon />
        <span className="sr-only">{t("language.choose")}: </span>
        <span lang={current.code}>{current.label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={i18n.language}
          onValueChange={(value) => {
            const lang = choices.find((l) => l.code === value);
            if (!lang) return;
            void i18n.changeLanguage(lang.code);
            storeLanguage(lang.code);
            save.mutate({ language: lang.code });
          }}
        >
          {choices.map((l) => (
            <DropdownMenuRadioItem key={l.code} value={l.code} lang={l.code}>
              {l.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
