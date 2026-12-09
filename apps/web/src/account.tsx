import { MessageSquareIcon } from "lucide-react";
import { buttonVariants } from "@school-os/ui/components/button";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { usePrefs } from "./prefs.tsx";
import { FEEDBACK_URL } from "./shell.tsx";

export function AccountPage() {
  const { theme, setTheme, dir, setDir } = usePrefs();

  return (
    <section aria-labelledby="account" className="flex max-w-prose flex-col gap-8">
      <h1 id="account" className="text-2xl font-semibold">
        Account
      </h1>
      <section aria-labelledby="display" className="flex flex-col gap-4">
        <h2 id="display" className="text-lg font-semibold">
          Display
        </h2>
        <div className="flex flex-col gap-2">
          <span id="theme-label" className="text-sm font-medium">
            Colour theme
          </span>
          <ToggleGroup
            aria-labelledby="theme-label"
            value={[theme]}
            onValueChange={(v: unknown[]) => {
              const next = v[0];
              if (next === "system" || next === "light" || next === "dark") setTheme(next);
            }}
            variant="outline"
          >
            <ToggleGroupItem value="system">System</ToggleGroupItem>
            <ToggleGroupItem value="light">Light</ToggleGroupItem>
            <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div className="flex flex-col gap-2">
          <span id="dir-label" className="text-sm font-medium">
            Text direction
          </span>
          <ToggleGroup
            aria-labelledby="dir-label"
            aria-describedby="dir-help"
            value={[dir]}
            onValueChange={(v: unknown[]) => {
              const next = v[0];
              if (next === "ltr" || next === "rtl") setDir(next);
            }}
            variant="outline"
          >
            <ToggleGroupItem value="ltr">Left to right</ToggleGroupItem>
            <ToggleGroupItem value="rtl">Right to left</ToggleGroupItem>
          </ToggleGroup>
          <p id="dir-help" className="text-sm text-muted-foreground">
            For checking Arabic layouts until translations arrive.
          </p>
        </div>
      </section>
      <section aria-labelledby="feedback" className="flex flex-col gap-2">
        <h2 id="feedback" className="text-lg font-semibold">
          Feedback
        </h2>
        <p className="text-sm text-muted-foreground">
          Tell us what is confusing, missing or broken.
        </p>
        <a
          href={FEEDBACK_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="Send feedback (opens GitHub in a new tab)"
          className={buttonVariants({ className: "w-fit" })}
        >
          <MessageSquareIcon data-icon="inline-start" />
          Send feedback
        </a>
      </section>
    </section>
  );
}
