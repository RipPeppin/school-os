/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where the help site is published, for example https://help.example.org. Unset hides the link. */
  readonly VITE_HELP_URL?: string;
}
