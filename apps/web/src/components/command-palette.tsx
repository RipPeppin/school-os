import { useState, type ComponentType } from "react";
import { useNavigate } from "@tanstack/react-router";
import { SearchIcon, UserIcon, UsersIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { clock, gradeName, personName } from "@school-os/ui/lib/format";
import { usePaletteSearch, useSections } from "../core/hooks.ts";
import { mayInClass, type ModuleCommand, type Person, type Section } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPage,
  CommandShortcut,
} from "@school-os/ui/components/command";
import { useScreenCommands, useShortcut, useShortcutHint } from "@school-os/ui/lib/shortcuts";
import { SequenceHint } from "./keyboard-shortcuts.tsx";

/** A screen the palette goes to: the same entries as the menu (issue 473). */
export type GoToCommand = {
  label: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  /** `g` then this letter goes here too, when the person has single-key shortcuts on (issue 475). */
  sequence?: string | undefined;
};

type InClass = Extract<ModuleCommand, { kind: "navigate-in-class" }>;

const KEYS = "mod+k";

/**
 * "Search or jump to…" in the header, and Ctrl/Command+K from anywhere, even inside a text field.
 * Lists what the open screen offers first, then the menu, then the modules' commands (issue 474).
 */
export function CommandPalette({
  goTo,
  commands,
  person,
}: {
  goTo: readonly GoToCommand[];
  /** `commandsFor` this person: anything else never shows, even if a screen offers it. */
  commands: readonly ModuleCommand[];
  person: Person;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  // The text typed: each opening starts empty, so no name stays between searches (issue 476).
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<string[]>([]);
  const show = () => {
    setPages([]);
    setQuery("");
    setOpen(true);
  };
  const pickingClass = pages.length > 0;
  const search = usePaletteSearch(open && !pickingClass ? query : "");
  const classes = useSections(open && pickingClass);
  const status = !pickingClass
    ? search.status
    : classes.isPending
      ? "loading"
      : classes.isError
        ? "error"
        : "idle";
  const hint = useShortcutHint(KEYS);
  useShortcut(KEYS, show, { description: t("palette.open") });
  const keywords = (c: ModuleCommand) =>
    ["en", "ar"].flatMap((lng) => [
      t(c.labelKey, { lng }),
      ...t(c.keywordsKey, { lng }).split(","),
    ]);
  const go = (href: string) => {
    setOpen(false);
    void navigate({ href });
  };

  const onScreen = useScreenCommands().flatMap(({ id, run }) =>
    commands.flatMap((c) => (c.kind === "action" && c.id === id ? [{ ...c, run }] : [])),
  );
  const inClass = commands.filter((c): c is InClass => c.kind === "navigate-in-class");
  const others = commands.filter((c) => c.kind !== "action");

  return (
    <>
      <Button variant="outline" size="sm" aria-keyshortcuts={hint.ariaKeyshortcuts} onClick={show}>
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
          query={query}
          onQueryChange={setQuery}
          pages={pages}
          onPagesChange={setPages}
          status={status}
          announcement={(change) =>
            change.type !== "results"
              ? null
              : change.count
                ? t("palette.results", { count: change.count })
                : change.loading
                  ? t("palette.searching")
                  : status === "error"
                    ? t("palette.failed")
                    : t("palette.empty")
          }
        >
          <CommandInput placeholder={t("palette.placeholder")} />
          <CommandList>
            <CommandPage>
              {onScreen.length > 0 && (
                <CommandGroup heading={t("palette.onScreen")}>
                  {onScreen.map((c) => (
                    <CommandItem
                      key={c.id}
                      value={c.id}
                      label={t(c.labelKey)}
                      keywords={keywords(c)}
                      onSelect={() => {
                        setOpen(false);
                        c.run();
                      }}
                    >
                      <c.icon />
                      {t(c.labelKey)}
                      {c.shortcut && <CommandShortcut shortcut={c.shortcut} />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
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
              {others.length > 0 && (
                <CommandGroup heading={t("palette.actions")}>
                  {others.map((c) => (
                    <CommandItem
                      key={c.labelKey}
                      value={`command:${c.to}`}
                      label={t(c.labelKey)}
                      keywords={keywords(c)}
                      // A class command opens its page of classes instead of running.
                      {...(c.kind === "navigate-in-class"
                        ? { page: c.to }
                        : { onSelect: () => go(c.to) })}
                    >
                      <c.icon />
                      {t(c.labelKey)}
                      {c.shortcut && <CommandShortcut shortcut={c.shortcut} />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {(["student", "class"] as const).map((kind) => {
                const group = search.results.filter((r) => r.kind === kind);
                return (
                  group.length > 0 && (
                    <CommandGroup
                      key={kind}
                      heading={t(kind === "student" ? "palette.students" : "palette.classes")}
                    >
                      {group.map((r) => {
                        const label = r.kind === "student" ? personName(r) : r.name;
                        const Icon = r.kind === "student" ? UserIcon : UsersIcon;
                        return (
                          <CommandItem
                            key={r.id}
                            value={`found:${r.id}`}
                            label={label}
                            // The server already matched these, Arabic spellings included.
                            keywords={[query]}
                            onSelect={() => {
                              setOpen(false);
                              void navigate({ href: r.href });
                            }}
                          >
                            <Icon />
                            {label}
                            {r.kind === "student" && r.gradeLevel !== undefined && (
                              // The slot hides the item's unused check icon, so the grade takes the row's end.
                              <span
                                data-slot="command-shortcut"
                                className="ms-auto text-xs text-muted-foreground"
                              >
                                {/* So a screen reader says "name, Grade 2", not the two run together. */}
                                <span className="sr-only">, </span>
                                {gradeName(r.gradeLevel)}
                              </span>
                            )}
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                  )
                );
              })}
            </CommandPage>
            {inClass.map((c) => (
              <CommandPage key={c.to} value={c.to}>
                {classes.isSuccess && (
                  <ClassChoices command={c} person={person} sections={classes.data} onPick={go} />
                )}
              </CommandPage>
            ))}
          </CommandList>
          <CommandEmpty>
            {(state) =>
              state.empty &&
              (state.loading
                ? t("palette.searching")
                : status === "error"
                  ? t("palette.failed")
                  : t("palette.empty"))
            }
          </CommandEmpty>
        </Command>
      </CommandDialog>
    </>
  );
}

/** The person's own classes where they may do what the command does, in timetable order. */
function ClassChoices({
  command,
  person,
  sections,
  onPick,
}: {
  command: InClass;
  person: Person;
  sections: readonly Section[];
  onPick: (href: string) => void;
}) {
  const { t } = useTranslation();
  const choices = sections
    .filter((s) => mayInClass(person, s, command.ability))
    .sort((a, b) => a.startsAt - b.startsAt);
  return (
    <CommandGroup heading={t(command.labelKey)}>
      {choices.map((s) => (
        <CommandItem
          key={s.id}
          value={s.id}
          label={s.courseName}
          onSelect={() => onPick(command.to.replace("$sectionId", s.id))}
        >
          {s.courseName}
          <span data-slot="command-shortcut" className="ms-auto text-xs text-muted-foreground">
            <span className="sr-only">, </span>
            {clock(s.startsAt)}
          </span>
        </CommandItem>
      ))}
    </CommandGroup>
  );
}
