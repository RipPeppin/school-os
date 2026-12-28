import type { Person } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback } from "@school-os/ui/components/avatar";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";

import { firstName, gradeName, initials } from "@school-os/ui/lib/format";

/** The sibling switcher: a parent changes child in one tap (docs/features.md). Hidden with one choice. */
export function ChildSwitcher({
  students,
  value,
  onChange,
  own,
}: {
  students: (Person & { left?: true | undefined })[];
  value?: string | undefined;
  onChange: (id: string) => void;
  /** Staff who are also parents: a first choice for their own classes, with this label and the value "own". */
  own?: string | undefined;
}) {
  const { t } = useTranslation();
  if (students.length < (own ? 1 : 2)) return null;
  return (
    <ToggleGroup
      aria-label={t("home.parent.chooseChild")}
      value={value ? [value] : []}
      onValueChange={(v) => v[0] && onChange(v[0])}
      variant="outline"
      className="flex-wrap"
    >
      {own && (
        <ToggleGroupItem value="own" className="h-auto min-h-10 px-3 py-1.5 font-medium">
          {own}
        </ToggleGroupItem>
      )}
      {students.map((s) => (
        <ToggleGroupItem key={s.id} value={s.id} className="h-auto gap-2 py-1.5 ps-1.5 pe-3">
          <Avatar className="size-7">
            <AvatarFallback>{initials(s)}</AvatarFallback>
          </Avatar>
          <span className="flex flex-col items-start leading-tight">
            <span className="font-medium" dir="auto">
              {firstName(s)}
            </span>
            <span className="text-xs text-muted-foreground">
              {s.left ? t("home.left.badge") : gradeName(s.gradeLevel ?? 0)}
            </span>
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
