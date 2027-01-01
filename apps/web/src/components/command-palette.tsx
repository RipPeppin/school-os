import { useRef, useEffect, useState, type ComponentType } from "react";
import { useNavigate } from "@tanstack/react-router";
import { SearchIcon, SquarePenIcon, TagIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { clock, personName } from "@school-os/ui/lib/format";
import { usePaletteSearch, useSections } from "../core/hooks.ts";
import {
  mayInClass,
  type RecentRecord,
  type SchoolHit,
  type ModuleManifest,
  type ModuleCommand,
  type Person,
  type Section,
} from "@school-os/contract";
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
import { Nicknames, type Naming } from "./nicknames.tsx";
import { SchoolResults, SearchFilters } from "./school-results.tsx";
import { SequenceHint } from "./keyboard-shortcuts.tsx";

/** A screen the palette goes to: the same entries as the menu (issue 473). */
export type GoToCommand = {
  label: string;
  keywords: string[];
  href: string;
  /** The child it opens for a parent (`childFor`). */
  student?: string | undefined;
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
  pathname,
  labels,
  onCompose,
}: {
  pathname: string;
  labels: ModuleManifest["records"];
  goTo: readonly GoToCommand[];
  /** `commandsFor` this person: anything else never shows, even if a screen offers it. */
  commands: readonly ModuleCommand[];
  person: Person;
  onCompose?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, changeOpen] = useState(false);
  const [naming, setNaming] = useState<Naming>();
  const [recent, setRecent] = useState<RecentRecord[]>([]);
  const [problem, setProblem] = useState<"failed" | "checkFailed">();
  const [checking, setChecking] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => pending.current?.abort(), []);
  // The text typed: each opening starts empty, so no name stays between searches (issue 476).
  const [query, changeQuery] = useState("");
  const setQuery = (text: string) => {
    pending.current?.abort();
    setChecking(false);
    setProblem(undefined);
    changeQuery(text);
  };
  const setOpen = (next: boolean) => {
    if (!next) setQuery("");
    changeOpen(next);
  };
  const [pages, setPages] = useState<string[]>([]);
  const show = () => {
    if (naming) return;
    setPages([]);
    setQuery("");
    setOpen(true);
  };
  const pickingClass = pages.length > 0;
  const search = usePaletteSearch(query, open && !pickingClass, recent, pathname);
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

  const pick = async (hit: SchoolHit, action: "name" | "open" | "source", href?: string) => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setChecking(true);
    const result = await search.check(controller.signal).catch(() => undefined);
    if (controller.signal.aborted) return;
    setChecking(false);
    const record = result?.items.find((r) => r.kind === hit.kind && r.id === hit.id);
    if (record) {
      if (action === "name" && record.nameTarget) {
        setOpen(false);
        setNaming({ target: record.nameTarget, title: record.title });
        return;
      }
      const source =
        record.answer?.kind === "decision" &&
        record.answer.decisions.flatMap((d) => d.sources).find((s) => s.href === href);
      if (action === "open" || (action === "source" && source)) {
        const { kind, id } = record;
        setRecent((current) =>
          [{ kind, id }, ...current.filter((r) => r.kind !== kind || r.id !== id)].slice(0, 6),
        );
        go(source ? source.href : record.href);
        return;
      }
    }
    setRecent((current) => current.filter((r) => r.kind !== hit.kind || r.id !== hit.id));
    setProblem(result ? "checkFailed" : "failed");
  };
  const message = problem
    ? t(`palette.${problem}`)
    : search.kind === "INVALID_FILTER"
      ? t("palette.badFilter")
      : undefined;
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
      {naming && <Nicknames record={naming} onClose={() => setNaming(undefined)} />}
      <CommandDialog
        className="top-[12dvh] max-h-[80dvh] sm:top-[20dvh] sm:max-h-[70dvh]"
        open={open}
        onOpenChange={setOpen}
        title={t("palette.title")}
        description={t("palette.description")}
      >
        <Command
          onKeyDownCapture={(event) => {
            // At the top level Escape dismisses search, including a failed or empty lookup.
            // Within a command the SDK handles Escape by going back to the list.
            if (
              event.key === "Escape" &&
              !pickingClass &&
              query &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            }
          }}
          query={query}
          onQueryChange={setQuery}
          pages={pages}
          onPagesChange={setPages}
          status={status}
          announcement={(change) =>
            change.type !== "results"
              ? null
              : (message ??
                (change.count
                  ? t("palette.results", { count: change.count })
                  : change.loading
                    ? t("palette.searching")
                    : status === "error"
                      ? t("palette.failed")
                      : t("palette.empty")))
          }
        >
          <CommandInput
            ref={input}
            autoComplete="off"
            maxLength={160}
            placeholder={t("palette.placeholder")}
          />
          {!pickingClass && (
            <>
              <SearchFilters
                query={query}
                replace={(text) => {
                  setQuery(text);
                  input.current?.focus();
                }}
              />
              {message ? (
                <p role="alert" className="px-3 py-2 text-sm">
                  {message}
                </p>
              ) : (
                <output className="px-3 pt-2 text-xs text-muted-foreground empty:hidden">
                  {checking
                    ? t("palette.checking")
                    : !query
                      ? t("palette.hint")
                      : search.kind === "AMBIGUOUS"
                        ? t("palette.choose")
                        : null}
                </output>
              )}
            </>
          )}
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
                    keywords={c.keywords}
                    onSelect={() => {
                      setOpen(false);
                      void navigate({ to: c.href, search: { student: c.student } });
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
              {(onCompose || others.length > 0) && (
                <CommandGroup heading={t("palette.actions")}>
                  {onCompose && (
                    <CommandItem
                      value="command:new-message"
                      label={t("messages.compose")}
                      keywords={["en", "ar"].flatMap((lng) => [
                        t("messages.compose", { lng }),
                        ...t("palette.command.composeKeywords", { lng }).split(","),
                      ])}
                      onSelect={() => {
                        setOpen(false);
                        onCompose();
                      }}
                    >
                      <SquarePenIcon aria-hidden />
                      {t("messages.compose")}
                    </CommandItem>
                  )}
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
              {!message && (
                <SchoolResults
                  labels={labels}
                  query={query}
                  items={search.results}
                  pick={(hit, action, href) => void pick(hit, action, href)}
                />
              )}
              <CommandGroup heading={t("palette.nicknameGroup")}>
                <CommandItem
                  value="my-nicknames"
                  label={t("palette.myNames")}
                  keywords={["en", "ar"].map((lng) => t("palette.myNames", { lng }))}
                  onSelect={() => {
                    setOpen(false);
                    setNaming({
                      target: { kind: "person", id: person.id },
                      title: personName(person),
                    });
                  }}
                >
                  <TagIcon aria-hidden />
                  {t("palette.myNames")}
                </CommandItem>
              </CommandGroup>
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
              !message &&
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
