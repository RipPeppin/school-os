import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { hasRole, type Person, type ThreadWithPeople } from "@school-os/contract";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { useTouchKeyboard } from "@school-os/ui/lib/send-keys";
import { Avatar, AvatarFallback } from "@school-os/ui/components/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";

import { useMe, useSetEnterToSend } from "../hooks.ts";

/** Whether Enter alone sends here: the person's choice, never on a touch keyboard. */
export function useEnterSends() {
  const touch = useTouchKeyboard();
  return useMe().enterToSend && !touch;
}

/** Under a message box: what Enter does, and the switch for it (issue 747). */
export function EnterHint({ id }: { id: string }) {
  const { t } = useTranslation();
  const { enterToSend } = useMe();
  const touch = useTouchKeyboard();
  const save = useSetEnterToSend();
  const switchId = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-3 px-1 text-xs text-muted-foreground">
      {!touch && (
        <label htmlFor={switchId} className="flex min-h-6 items-center gap-1.5">
          <Checkbox
            id={switchId}
            checked={enterToSend}
            onCheckedChange={(on) => save.mutate({ on })}
          />
          {t("messages.enterSends")}
        </label>
      )}
      <span id={id}>
        {touch
          ? t("messages.enterAddsLine")
          : enterToSend
            ? t("messages.newLine")
            : t("messages.ctrlSends")}
      </span>
    </div>
  );
}

/** Phones only: back from a conversation or a new message to the list. */
export function BackLink() {
  const { t } = useTranslation();
  return (
    <Link
      to="/inbox"
      className="flex w-fit items-center gap-1 rounded-md py-1 text-sm underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring lg:hidden"
    >
      <ArrowLeftIcon aria-hidden="true" className="size-4 rtl:rotate-180" />
      {t("messages.back")}
    </Link>
  );
}

export function PersonAvatar({ person }: { person: Person | undefined }) {
  return (
    <Avatar aria-hidden="true" className="size-9 bg-muted text-muted-foreground">
      <AvatarFallback>
        {person ? `${person.givenName[0] ?? ""}${person.familyName[0] ?? ""}` : "?"}
      </AvatarFallback>
    </Avatar>
  );
}

/** The name to show: the Arabic spelling in Arabic when the school has one. */
export function usePersonName() {
  const { i18n } = useTranslation();
  return (p: Pick<Person, "givenName" | "familyName" | "arabicName">) =>
    i18n.language === "ar" && p.arabicName ? p.arabicName : `${p.givenName} ${p.familyName}`;
}

/** Several names as one phrase, in the viewer's language. */
export function useNameList() {
  const { i18n } = useTranslation();
  const name = usePersonName();
  return (people: Parameters<typeof name>[0][]) =>
    new Intl.ListFormat(i18n.language).format(people.map(name));
}

/** For staff: what to say beside the name of a parent, such as "Parent · Amal Idris". */
export function useWriterWords() {
  const { t } = useTranslation();
  const name = usePersonName();
  const me = useMe();
  const staff = hasRole(me.person, "teacher") || hasRole(me.person, "admin");
  return ({ about, participants }: ThreadWithPeople, ids: string[]) => {
    if (!staff) return null;
    if (about && ids.some((id) => about.guardianIds.some((g) => g === id)))
      return t("messages.parentOf", { child: name(about) });
    // A conversation that names no child still says a parent wrote it.
    const parent = participants.some(
      (p) =>
        ids.includes(p.id) &&
        hasRole(p, "parent") &&
        !hasRole(p, "teacher") &&
        !hasRole(p, "admin"),
    );
    return parent ? t("messages.parent") : null;
  };
}

/** Today: the time. This week: the weekday. Older: the date. */
export function useDates() {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  return {
    short(iso: string) {
      const d = new Date(iso);
      const days = (Date.now() - d.getTime()) / 86_400_000;
      if (new Date().toDateString() === d.toDateString())
        return d.toLocaleTimeString(lang, { hour: "numeric", minute: "2-digit" });
      if (days < 6) return d.toLocaleDateString(lang, { weekday: "short" });
      return d.toLocaleDateString(lang, { month: "short", day: "numeric" });
    },
  };
}

/** A labelled select over a short list of options. */
export function LabeledSelect({
  id,
  label,
  value,
  onChange,
  options,
  invalid,
  describedBy,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  invalid?: boolean;
  describedBy?: string | undefined;
}) {
  const fallback = useId();
  const inputId = id ?? fallback;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium">
        {label}
      </label>
      <Select items={options} value={value} onValueChange={(v) => onChange(v ?? "")}>
        <SelectTrigger
          id={inputId}
          className="w-full"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
