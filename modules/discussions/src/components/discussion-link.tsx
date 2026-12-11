import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { SectionId } from "@school-os/contract";

/** Where discussion links go: the class tab for staff, or the student's own Discussions page. */
export type Place = { sectionId: SectionId; student: boolean };

/** A link to a class's discussions, or to one of them when `open` is set. */
export function ToDiscussion({
  place,
  open,
  className,
  children,
}: {
  place: Place;
  open?: string;
  className: string;
  children: ReactNode;
}) {
  return place.student ? (
    <Link to="/discussions" search={{ class: place.sectionId, open }} className={className}>
      {children}
    </Link>
  ) : (
    <Link
      to="/classes/$sectionId/discussions"
      params={{ sectionId: place.sectionId }}
      search={{ open }}
      className={className}
    >
      {children}
    </Link>
  );
}
