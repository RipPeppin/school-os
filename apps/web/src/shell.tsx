import { DirectionProvider } from "@base-ui/react/direction-provider";
import { Link, Outlet } from "@tanstack/react-router";
import { MessageSquareIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@school-os/ui/components/button";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";

type Dir = "ltr" | "rtl";

// Placeholder until the in-app feedback form exists. Stays on every screen until beta ends (docs/releasing.md).
const FEEDBACK_URL = "https://github.com/Today20092/school-os/issues/new";

export function Shell() {
  const [theme, setTheme] = useState<ThemePreference>(() => window.__theme.read());
  const [dir, setDir] = useState<Dir>("ltr");

  const changeTheme = (value: unknown[]) => {
    const next = value[0];
    if (next === "system" || next === "light" || next === "dark") {
      window.__theme.set(next);
      setTheme(next);
    }
  };

  const changeDir = (value: unknown[]) => {
    const next = value[0];
    if (next === "ltr" || next === "rtl") {
      // Developer check for Arabic layouts; real language switching comes with translations (#25).
      document.documentElement.dir = next;
      setDir(next);
    }
  };

  return (
    <DirectionProvider direction={dir}>
      <div className="flex min-h-svh flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
          <Link to="/classes" className="font-semibold">
            school-os
          </Link>
          <span className="text-xs text-muted-foreground">Fake data</span>
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <ToggleGroup
              aria-label="Colour theme"
              value={[theme]}
              onValueChange={changeTheme}
              variant="outline"
              size="sm"
            >
              <ToggleGroupItem value="system">System</ToggleGroupItem>
              <ToggleGroupItem value="light">Light</ToggleGroupItem>
              <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
            </ToggleGroup>
            <ToggleGroup
              aria-label="Text direction"
              value={[dir]}
              onValueChange={changeDir}
              variant="outline"
              size="sm"
            >
              <ToggleGroupItem value="ltr">LTR</ToggleGroupItem>
              <ToggleGroupItem value="rtl">RTL</ToggleGroupItem>
            </ToggleGroup>
            <Button
              nativeButton={false}
              render={
                <a
                  href={FEEDBACK_URL}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Feedback (opens GitHub in a new tab)"
                />
              }
            >
              <MessageSquareIcon data-icon="inline-start" />
              Feedback
            </Button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
          <Outlet />
        </main>
      </div>
    </DirectionProvider>
  );
}
