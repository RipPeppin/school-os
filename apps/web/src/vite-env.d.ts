/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where the help site is published, for example https://help.example.org. Unset hides the link. */
  readonly VITE_HELP_URL?: string;
  /** "server" calls the school-os server at /rpc on this origin; unset answers from fake data. */
  readonly VITE_API?: "server";
}
