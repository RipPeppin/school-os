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

import { languages } from "../lib/i18n.ts";
import { useSetLanguage } from "../core/hooks.ts";

export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  const save = useSetLanguage();
  const current = languages.find((l) => l.code === i18n.language) ?? languages[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={buttonVariants({ variant: "ghost", size: "sm" })}
        aria-label={t("language.choose")}
      >
        <LanguagesIcon />
        <span lang={current.code}>{current.label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={i18n.language}
          onValueChange={(value) => {
            const lang = languages.find((l) => l.code === value);
            if (!lang) return;
            void i18n.changeLanguage(lang.code);
            save.mutate({ language: lang.code });
          }}
        >
          {languages.map((l) => (
            <DropdownMenuRadioItem key={l.code} value={l.code} lang={l.code}>
              {l.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
