import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { Person } from "@school-os/contract";
import { Avatar, AvatarFallback } from "@school-os/ui/components/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";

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
    long: (iso: string) =>
      new Date(iso).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" }),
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
