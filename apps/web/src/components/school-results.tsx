import { senderIcon } from "@school-os/ui/lib/icons";
import {
  CalendarDaysIcon,
  FolderIcon,
  ClipboardListIcon,
  MessagesSquareIcon,
  UtensilsIcon,
  BookOpenIcon,
  FileTextIcon,
  LinkIcon,
  MessageSquareIcon,
  TagIcon,
  UserIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { searchTokens, type ModuleManifest, type SchoolHit } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { CommandGroup, CommandItem } from "@school-os/ui/components/command";
import { clock, gradeName, shortDate, time } from "@school-os/ui/lib/format";

export function SearchFilters({
  query,
  replace,
}: {
  query: string;
  replace: (text: string) => void;
}) {
  const { t } = useTranslation();
  const tokens = searchTokens(query);
  if (!tokens.some((row) => row.key)) return null;
  return (
    <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto px-2 pt-2">
      {tokens.map(
        ({ key, token }, i) =>
          key && (
            <Button
              key={i + token}
              size="sm"
              variant="secondary"
              type="button"
              className="max-w-full"
              aria-label={t("palette.removeFilter", { filter: token })}
              onClick={() =>
                replace(
                  tokens
                    .filter((_, index) => index !== i)
                    .map((row) => row.token)
                    .join(" "),
                )
              }
            >
              <bdi dir="ltr" className="truncate">
                {token}
              </bdi>
              <XIcon aria-hidden />
            </Button>
          ),
      )}
    </div>
  );
}

const icons = {
  event: CalendarDaysIcon,
  project: FolderIcon,
  survey: ClipboardListIcon,
  discussion: MessagesSquareIcon,
  meal: UtensilsIcon,
  student: UserIcon,
  staff: UserIcon,
  class: BookOpenIcon,
  group: UsersIcon,
  staffGroup: UsersIcon,
  message: senderIcon.staff,
  thread: MessageSquareIcon,
  document: FileTextIcon,
  note: FileTextIcon,
  announcement: FileTextIcon,
  decision: senderIcon.staff,
  channel: senderIcon.staff,
};
const timestamp = (date: string) => shortDate(date) + " " + time(date);

function Detail({ hit }: { hit: SchoolHit }) {
  const { t, i18n } = useTranslation();
  const a = hit.answer;
  if (!a) return hit.detail && hit.detail !== hit.title ? <bdi>{hit.detail}</bdi> : null;
  if (a.kind === "teachers")
    return t("palette.teacher", { names: new Intl.ListFormat(i18n.language).format(a.names) });
  if (a.kind === "meeting") {
    const { days, startsAt, endsAt, room } = a.meeting;
    const weekday = new Intl.DateTimeFormat(i18n.language, { weekday: "short" });
    const when = new Intl.ListFormat(i18n.language).format(
      days.map((d) => weekday.format(new Date(2024, 0, d))),
    );
    return [room, when, clock(startsAt) + " – " + clock(endsAt)].filter(Boolean).join(" · ");
  }
  return a.decisions.map((d, i) => (
    <span key={i} className="block">
      {t("palette.decisionBy", {
        summary: d.summary || t("palette.noSummary"),
        name: d.resolver || t("palette.noResolver"),
        date: timestamp(d.at),
      })}
      {d.reopenedAt && " · " + t("palette.reopened", { date: timestamp(d.reopenedAt) })}
    </span>
  ));
}

type Props = {
  query: string;
  items: SchoolHit[];
  labels: ModuleManifest["records"];
  pick: (hit: SchoolHit, action: "open" | "name" | "source", href?: string) => void;
};
/** Keep the server order, including a strong class result ahead of weaker name matches.
 * Source links are separate options so Arrow keys and Enter can reach them. */
export function SchoolResults({ query, items, labels, pick }: Props) {
  const { t, i18n } = useTranslation();
  const title = (hit: SchoolHit) => (i18n.language === "ar" && hit.arabicName) || hit.title;
  const groups: { heading: string; rows: SchoolHit[] }[] = [];
  for (const hit of items) {
    const label = labels[hit.kind];
    if (!label) continue;
    const heading = query.trim() ? t(label) : t("palette.recent");
    const last = groups.at(-1);
    if (last?.heading === heading) last.rows.push(hit);
    else groups.push({ heading, rows: [hit] });
  }
  const editable = query.trim() ? items.filter((h) => h.nameTarget) : [];
  return (
    <>
      {groups.map(({ heading, rows }, group) => (
        <CommandGroup key={group + heading} heading={heading}>
          {rows.map((hit) => {
            const key = hit.kind + ":" + hit.id;
            const Icon = icons[hit.kind];
            const sources =
              hit.answer?.kind === "decision" ? hit.answer.decisions.flatMap((d) => d.sources) : [];
            return (
              <Fragment key={key}>
                <CommandItem
                  value={"found:" + key}
                  label={title(hit)}
                  keywords={[query]}
                  onSelect={() => pick(hit, "open")}
                >
                  <Icon aria-hidden />
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <bdi className="line-clamp-2 font-medium">{title(hit)}</bdi>
                    {(hit.detail || hit.answer) && (
                      <span
                        className={
                          hit.answer ? "block" : "line-clamp-2 text-xs text-muted-foreground"
                        }
                      >
                        <Detail hit={hit} />
                      </span>
                    )}
                  </span>
                  <span data-slot="command-shortcut" className="text-xs text-muted-foreground">
                    {hit.kind === "student" && hit.gradeLevel !== undefined && (
                      <>
                        <span className="sr-only">, </span>
                        {gradeName(hit.gradeLevel)}
                      </>
                    )}
                  </span>
                </CommandItem>
                {sources.map((source, i) => (
                  <CommandItem
                    key={i}
                    value={"source:" + key + ":" + i}
                    label={source.title}
                    keywords={[query]}
                    className="ps-8"
                    onSelect={() => pick(hit, "source", source.href)}
                  >
                    <LinkIcon aria-hidden />
                    <bdi className="line-clamp-2 wrap-anywhere text-xs">
                      {t("palette.source", { message: source.title })}
                    </bdi>
                  </CommandItem>
                ))}
              </Fragment>
            );
          })}
        </CommandGroup>
      ))}
      {editable.length > 0 && (
        <CommandGroup heading={t("palette.nicknameGroup")}>
          {editable.map((hit) => (
            <CommandItem
              key={hit.kind + hit.id}
              value={"names:" + hit.kind + ":" + hit.id}
              label={t("palette.editNames", { name: title(hit) })}
              keywords={[query]}
              onSelect={() => pick(hit, "name")}
            >
              <TagIcon aria-hidden />
              <span className="wrap-anywhere">{t("palette.editNames", { name: title(hit) })}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
    </>
  );
}
