import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import type { LegacyPerson as Person } from "@school-os/contract";
import { Avatar, AvatarFallback } from "@school-os/ui/components/avatar";

export function BackLink() {
  return (
    <Link
      to="/inbox"
      className="flex w-fit items-center gap-1 rounded-md py-1 text-sm underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring md:hidden"
    >
      <ArrowLeftIcon aria-hidden="true" className="size-4 rtl:rotate-180" />
      Back to conversations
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

export const fullName = (p: Person) => `${p.givenName} ${p.familyName}`;
