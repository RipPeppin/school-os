import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Input } from "@school-os/ui/components/input";
import { Choice, Modal, normalize, useHub } from "./parts.tsx";

type Entry = { glyph: string; name: string; terms: string; tones: string[] };
type Annotation = { tts?: string[]; default?: string[] };
const valid = new RegExp("^\\p{RGI_Emoji}$", "v");
const tones = ["", "🏻", "🏼", "🏽", "🏾", "🏿"] as const;
const pageSize = 48;

// Keep the dictionary off the inbox path. Names and search terms are bundled locally.
async function load(arabic: boolean) {
  const [english, translated] = await Promise.all([
    import("emojibase-data/en/compact.json"),
    arabic ? import("cldr-annotations-full/annotations/ar/annotations.json") : undefined,
  ]);
  const labels: Record<string, Annotation> | undefined =
    translated?.default.annotations.annotations;
  const entries: Entry[] = [];
  for (const item of english.default) {
    if (!valid.test(item.unicode)) continue;
    const localized = labels?.[item.unicode.replaceAll("\ufe0f", "")];
    const name = localized?.tts?.[0] ?? item.label;
    // Normalised once, so a keystroke runs only substring checks.
    const terms = normalize(
      [name, item.label, ...(item.tags ?? []), ...(localized?.default ?? [])].join(" "),
    );
    entries.push({
      glyph: item.unicode,
      name,
      terms,
      tones: item.skins?.map((s) => s.unicode) ?? [],
    });
  }
  return entries;
}
/** Each language's list is built once per page load, so the picker opens at once the second time. */
const built = new Map<boolean, Promise<Entry[]>>();
function dictionary(arabic: boolean) {
  let entries = built.get(arabic);
  if (!entries) {
    entries = load(arabic);
    built.set(arabic, entries);
    // A failed chunk load may succeed next time.
    entries.catch(() => built.delete(arabic));
  }
  return entries;
}

export function EmojiPicker({
  close,
  pick,
  reacting = false,
}: {
  close: () => void;
  pick: (glyph: string) => void;
  reacting?: boolean;
}) {
  const { t, d } = useHub();
  const arabic = useTranslation().i18n.language.startsWith("ar");
  const [items, set] = useState<Entry[]>();
  const [search, find] = useState("");
  const [tone, select] = useState("");
  const [limit, show] = useState(pageSize);
  const typed = search.trim();
  const direct = valid.test(typed);
  useEffect(() => {
    let mounted = true;
    void dictionary(arabic).then(
      (data) => {
        if (mounted) set(data);
      },
      () => {
        if (mounted) set([]);
      },
    );
    return () => {
      mounted = false;
    };
  }, [arabic]);
  const results = useMemo(() => {
    if (!items || !typed) return items ?? [];
    const parts = normalize(typed).split(/\s+/);
    return items.filter(
      (x) =>
        parts.every((part) => x.terms.includes(part)) ||
        x.glyph === typed ||
        x.tones.includes(typed),
    );
  }, [items, typed]);
  const title = reacting ? t("react") : t("insertEmoji");
  const glyph = (item: Entry) =>
    tone ? (item.tones.find((e) => e.includes(tone) && valid.test(e)) ?? item.glyph) : item.glyph;
  const first = results[0];
  return (
    <Modal title={title} close={close}>
      {!!d.preferences.favorites.length && (
        <div className="flex flex-wrap gap-1">
          {d.preferences.favorites.map((e) => (
            <Button
              key={e}
              variant="outline"
              size="icon-lg"
              className="text-lg"
              aria-label={reacting ? t("reactWith", { emoji: e }) : e}
              onClick={() => pick(e)}
            >
              {e}
            </Button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-36 flex-1 flex-col gap-1 text-sm font-medium">
          {t("findEmoji")}
          <Input
            type="search"
            dir="auto"
            value={search}
            maxLength={80}
            onChange={(e) => {
              find(e.target.value);
              show(pageSize);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && (direct || first)) {
                e.preventDefault();
                pick(direct ? typed : first ? glyph(first) : typed);
              }
            }}
          />
        </label>
        <div className="min-w-28">
          <Choice
            compact
            label={t("skinTone")}
            value={tone}
            set={select}
            options={tones.map((value, i) => ({
              value,
              label: value
                ? "👋" +
                  value +
                  " " +
                  t(
                    (
                      [
                        "toneDefault",
                        "toneLight",
                        "toneMediumLight",
                        "toneMedium",
                        "toneMediumDark",
                        "toneDark",
                      ] as const
                    )[i] ?? "toneDefault",
                  )
                : t("toneDefault"),
            }))}
          />
        </div>
      </div>
      {direct ? (
        <Button onClick={() => pick(typed)}>
          {typed} {title}
        </Button>
      ) : !items ? (
        <output>{t("loadingEmoji")}</output>
      ) : items.length === 0 ? (
        <p>{t("pickEmoji")}</p>
      ) : !first ? (
        <output>{t("noMatches")}</output>
      ) : (
        <div className="max-h-[42dvh] overflow-y-auto overscroll-contain p-1">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-1">
            {results.slice(0, limit).map((item) => {
              const emoji = glyph(item);
              return (
                <Button
                  key={item.glyph}
                  variant="ghost"
                  size="icon-lg"
                  title={item.name}
                  aria-label={item.name}
                  className="size-10 text-xl"
                  onClick={() => pick(emoji)}
                >
                  {emoji}
                </Button>
              );
            })}
          </div>
          {results.length > limit && (
            <Button
              variant="outline"
              className="mt-3 w-full"
              onClick={() => show((n) => n + pageSize)}
            >
              {t("showMore")}
            </Button>
          )}
        </div>
      )}
    </Modal>
  );
}
