import { DirectionProvider } from "@base-ui/react/direction-provider";
import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";

export type Dir = "ltr" | "rtl";

type Prefs = {
  theme: ThemePreference;
  setTheme: (next: ThemePreference) => void;
  dir: Dir;
  setDir: (next: Dir) => void;
};

const PrefsContext = createContext<Prefs | null>(null);

/** Theme and text direction, set from the Account page and applied to the whole app. */
export function PrefsProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(() => window.__theme.read());
  const [dir, setDirState] = useState<Dir>(() =>
    document.documentElement.dir === "rtl" ? "rtl" : "ltr",
  );

  const setTheme = (next: ThemePreference) => {
    window.__theme.set(next);
    setThemeState(next);
  };
  const setDir = (next: Dir) => {
    // Developer check for Arabic layouts; real language switching comes with translations (#25).
    document.documentElement.dir = next;
    setDirState(next);
  };

  return (
    <PrefsContext value={{ theme, setTheme, dir, setDir }}>
      <DirectionProvider direction={dir}>{children}</DirectionProvider>
    </PrefsContext>
  );
}

export function usePrefs() {
  const prefs = useContext(PrefsContext);
  if (!prefs) throw new Error("usePrefs needs PrefsProvider");
  return prefs;
}
