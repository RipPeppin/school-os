import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@school-os/ui/components/alert";

/** Why work and classes are missing for a student who left the school (issue 925). */
export function LeftNote({ children }: { children: ReactNode }) {
  return (
    <Alert role="note">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
