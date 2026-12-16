import { useState, type ComponentType } from "react";
import { useNavigate } from "@tanstack/react-router";
import { SearchIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@school-os/ui/components/command";
import { useShortcut, useShortcutHint } from "@school-os/ui/lib/shortcuts";
import { SequenceHint } from "./keyboard-shortcuts.tsx";

/** A screen the palette goes to: the same entries as the menu (issue 473). */
export type GoToCommand = {
  label: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  /** `g` then this letter goes here too, when the person has single-key shortcuts on (issue 475). */
  sequence?: string | undefined;
};

const KEYS = "mod+k";

/** "Search or jump to…" in the header, and Ctrl/Command+K from anywhere, even inside a text field. */
export function CommandPalette({ goTo }: { goTo: readonly GoToCommand[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const hint = useShortcutHint(KEYS);
  useShortcut(KEYS, () => setOpen(true), { description: t("palette.open") });

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-keyshortcuts={hint.ariaKeyshortcuts}
        onClick={() => setOpen(true)}
      >
        <SearchIcon data-icon="inline-start" />
        {/* Words from lg up: with the sidebar open at md, the header has no room for them. */}
        <span className="max-lg:sr-only">{t("palette.button")}</span>
        <kbd aria-hidden className="font-sans text-xs text-muted-foreground max-lg:hidden">
          {hint.text}
        </kbd>
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title={t("palette.title")}
        description={t("palette.description")}
      >
        <Command
          announcement={(change) =>
            change.type !== "results"
              ? null
              : change.count
                ? t("palette.results", { count: change.count })
                : t("palette.empty")
          }
        >
          <CommandInput placeholder={t("palette.placeholder")} />
          <CommandList>
            <CommandGroup heading={t("palette.goTo")}>
              {goTo.map((c) => (
                <CommandItem
                  key={c.href}
                  value={c.href}
                  label={c.label}
                  onSelect={() => {
                    setOpen(false);
                    void navigate({ to: c.href });
                  }}
                >
                  <c.icon />
                  {c.label}
                  {c.sequence && (
                    // Hidden from screen readers: the `?` sheet lists them, and each option stays short.
                    <CommandShortcut aria-hidden>
                      <SequenceHint letter={c.sequence} />
                    </CommandShortcut>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          <CommandEmpty>{t("palette.empty")}</CommandEmpty>
        </Command>
      </CommandDialog>
    </>
  );
}
