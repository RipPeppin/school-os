import { type ReactNode, useEffect, useId, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Checkbox } from "@school-os/ui/components/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@school-os/ui/components/field";
import { shortcuts, useShortcut } from "@school-os/ui/lib/shortcuts";
import { useMe, useSetSingleKeyShortcuts } from "../core/hooks.ts";

/** What `shortcuts.list()` returns. Read before the sheet opens: a modal pauses the screen's shortcuts. */
export type Listed = ReturnType<typeof shortcuts.list>;

type Screen = { label: string; href: string; sequence?: string | undefined };

// "؟" is what Shift+/ types on an Arabic layout.
const HELP_KEYS = "? ؟";
// Registered by the shell (the palette and the menu), so they work on every screen.
const EVERYWHERE = new Set(["mod+k", "mod+b", HELP_KEYS]);
const SEQUENCE_MS = 1500;

/** "G then H", for the sheet and the palette. Keys stay left-to-right inside Arabic text. */
export function SequenceHint({ letter }: { letter: string }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1">
      <Key>G</Key>
      {t("shortcuts.then")}
      <Key>{letter.toUpperCase()}</Key>
    </span>
  );
}

function Key({ children }: { children: string }) {
  return (
    <kbd dir="ltr" className="rounded border bg-muted px-1.5 font-sans text-xs">
      {children}
    </kbd>
  );
}

/**
 * `?` and the `g` sequences, while the person has single-key shortcuts on (WCAG 2.1.4). Plain
 * letters never fire in a text field or while an input method composes: UI SDK skips those.
 */
export function useSingleKeyShortcuts(screens: readonly Screen[], openSheet: () => void) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const on = useMe().singleKeyShortcuts;
  const disarm = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => disarm.current?.(), []);

  useShortcut(on ? HELP_KEYS : null, openSheet, { description: t("shortcuts.open") });
  // UI SDK has no sequences: after `g`, register each screen's letter for a moment. Matched the
  // way UI SDK matches every shortcut, so `g` `h` works on an Arabic layout too.
  // shortcut: another key pressed in between doesn't cancel it; the timeout does.
  useShortcut(on ? "g" : null, () => {
    disarm.current?.();
    const offs = screens.flatMap(({ href, sequence }) =>
      sequence
        ? [
            shortcuts.register(sequence, () => {
              disarm.current?.();
              void navigate({ to: href });
            }),
          ]
        : [],
    );
    const timer = setTimeout(() => disarm.current?.(), SEQUENCE_MS);
    disarm.current = () => {
      clearTimeout(timer);
      for (const off of offs) off();
      disarm.current = undefined;
    };
  });
}

/** The `?` sheet: the shortcuts that work on this screen, and the switch for single-key ones. */
export function ShortcutSheet({
  open,
  onOpenChange,
  listed,
  screens,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  listed: Listed;
  screens: readonly Screen[];
}) {
  const { t } = useTranslation();
  const on = useMe().singleKeyShortcuts;
  const save = useSetSingleKeyShortcuts();
  const switchId = useId();
  const described = listed.filter((s) => s.description && (on || s.keys !== HELP_KEYS));
  const everywhere = described.filter((s) => EVERYWHERE.has(s.keys));
  const here = described.filter((s) => !EVERYWHERE.has(s.keys));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("shortcuts.title")}</DialogTitle>
          <DialogDescription>{t("shortcuts.description")}</DialogDescription>
        </DialogHeader>
        <section aria-labelledby={`${switchId}-everywhere`} className="flex flex-col gap-2">
          <h3 id={`${switchId}-everywhere`} className="font-medium">
            {t("shortcuts.everywhere")}
          </h3>
          <ul className="flex flex-col gap-1">
            {everywhere.map((s, i) => (
              <Row key={`${s.keys}-${i}`} label={s.description ?? ""}>
                <Key>{s.hint}</Key>
              </Row>
            ))}
            {screens.map(
              (s) =>
                s.sequence && (
                  <Row key={s.href} label={t("shortcuts.goTo", { screen: s.label })}>
                    <SequenceHint letter={s.sequence} />
                  </Row>
                ),
            )}
          </ul>
        </section>
        <section aria-labelledby={`${switchId}-here`} className="flex flex-col gap-2">
          <h3 id={`${switchId}-here`} className="font-medium">
            {t("shortcuts.thisScreen")}
          </h3>
          {here.length ? (
            <ul className="flex flex-col gap-1">
              {here.map((s, i) => (
                <Row key={`${s.keys}-${i}`} label={s.description ?? ""}>
                  <Key>{s.hint}</Key>
                </Row>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">{t("shortcuts.none")}</p>
          )}
        </section>
        <Field orientation="horizontal" className="border-t pt-4">
          <Checkbox
            id={switchId}
            checked={on}
            onCheckedChange={(checked) => save.mutate({ on: checked })}
            aria-describedby={`${switchId}-help`}
          />
          <FieldContent>
            <FieldLabel htmlFor={switchId}>{t("shortcuts.switch")}</FieldLabel>
            <FieldDescription id={`${switchId}-help`}>{t("shortcuts.switchHelp")}</FieldDescription>
          </FieldContent>
        </Field>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-4">
      <span>{label}</span>
      {children}
    </li>
  );
}
