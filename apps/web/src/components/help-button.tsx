import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { CircleHelpIcon, ExternalLinkIcon, KeyboardIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "@school-os/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@school-os/ui/components/sheet";

import { type Block, type Inline, parseHelp } from "../lib/help-markdown.ts";
import { useMe } from "../core/hooks.ts";
import { helpSlugFor } from "../menu.ts";
import { shortcuts } from "@school-os/ui/lib/shortcuts";
import type { Listed } from "./keyboard-shortcuts.tsx";

// The help pages ship with the app, so help works offline and before the help site exists (#29).
const pages = import.meta.glob<string>("../../../help/src/content/docs/**/*.md", {
  query: "?raw",
  import: "default",
});
const root = "../../../help/src/content/docs";

const helpSite = import.meta.env.VITE_HELP_URL?.replace(/\/$/, "");

/** "?" in the header: how to do what this screen is for, and the keyboard shortcuts. */
export function HelpButton({ onShortcuts }: { onShortcuts: (listed: Listed) => void }) {
  const { t, i18n } = useTranslation();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const slug = helpSlugFor(pathname, useMe().person);
  const [open, setOpen] = useState(false);
  // Read as the panel opens: while it is open, the modal panel pauses the screen's shortcuts.
  const [listed, setListed] = useState<Listed>([]);
  // The page in the viewer's language when it has been translated, else English.
  const translated = pages[`${root}/${i18n.language}/${slug}.md`];
  const lang = translated ? i18n.language : "en";
  const key = `${lang}/${slug}`;
  const [loaded, setLoaded] = useState<
    { kind: "page"; key: string; blocks: Block[] } | { kind: "failed"; key: string }
  >();
  const current = loaded?.key === key ? loaded : undefined;
  const blocks = current?.kind === "page" ? current.blocks : undefined;
  const failed = current?.kind === "failed";

  useEffect(() => {
    let live = open;
    const load = open ? (translated ?? pages[`${root}/${slug}.md`]) : undefined;
    // Offline, or a deploy replaced the file: say so instead of loading forever.
    void load?.().then(
      (md) => {
        if (live) setLoaded({ kind: "page", key, blocks: parseHelp(md) });
      },
      () => {
        if (live) setLoaded({ kind: "failed", key });
      },
    );
    return () => {
      live = false;
    };
  }, [open, key, translated, slug]);

  const [title, ...body] = blocks ?? [];
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) setListed(shortcuts.list());
        setOpen(next);
      }}
    >
      <SheetTrigger className={buttonVariants({ variant: "ghost", size: "sm" })}>
        <CircleHelpIcon />
        <span className="max-sm:sr-only">{t("help.button")}</span>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>
            {title?.type === "heading" ? (
              <span lang={lang} dir={i18n.dir(lang)}>
                <Text text={title.text} />
              </span>
            ) : (
              t("help.button")
            )}
          </SheetTitle>
          {lang !== i18n.language && <SheetDescription>{t("help.englishOnly")}</SheetDescription>}
        </SheetHeader>
        <div
          lang={lang}
          dir={i18n.dir(lang)}
          className="flex flex-col gap-3 overflow-y-auto px-4 pb-6 text-sm leading-relaxed"
        >
          {!blocks && !failed && <p className="text-muted-foreground">{t("help.loading")}</p>}
          {failed && (
            <div role="alert" className="flex flex-col items-start gap-3">
              <p>{t("help.failed")}</p>
              <Button variant="outline" size="sm" onClick={() => location.reload()}>
                {t("help.reload")}
              </Button>
            </div>
          )}
          {body.map((b, i) => (
            <HelpBlock key={i} block={b} />
          ))}
          {helpSite && blocks && (
            <a
              href={`${helpSite}/${i18n.language === "en" ? "" : `${i18n.language}/`}${slug === "index" ? "" : `${slug}/`}`}
              target="_blank"
              rel="noreferrer"
              lang={i18n.language}
              dir={i18n.dir()}
              className="inline-flex items-center gap-1 self-start font-medium text-primary underline underline-offset-4"
            >
              {t("help.fullPage")}
              <ExternalLinkIcon aria-hidden className="size-4" />
            </a>
          )}
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            lang={i18n.language}
            dir={i18n.dir()}
            onClick={() => {
              setOpen(false);
              onShortcuts(listed);
            }}
          >
            <KeyboardIcon data-icon="inline-start" />
            {t("help.shortcuts")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Text({ text }: { text: Inline }) {
  return text.map((part, i) =>
    part.bold ? <strong key={i}>{part.text}</strong> : <span key={i}>{part.text}</span>,
  );
}

function HelpBlock({ block }: { block: Block }) {
  if (block.type === "heading")
    return (
      <h3 className="font-heading font-bold">
        <Text text={block.text} />
      </h3>
    );
  if (block.type === "paragraph")
    return (
      <p>
        <Text text={block.text} />
      </p>
    );
  const List = block.ordered ? "ol" : "ul";
  return (
    <List className={`flex flex-col gap-2 ps-5 ${block.ordered ? "list-decimal" : "list-disc"}`}>
      {block.items.map((item, i) => (
        <li key={i}>
          <Text text={item.text} />
          {item.children.length > 0 && (
            <ul className="mt-1 flex list-disc flex-col gap-1 ps-5">
              {item.children.map((c, j) => (
                <li key={j}>
                  <Text text={c} />
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </List>
  );
}
