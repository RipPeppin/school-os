# Building screens on the fake school

The app runs entirely in the browser against a fake school, so you can build and click through every screen without a server ([ADR 0002](adr/0002-screens-talk-only-to-the-api-contract.md)). This page is for anyone, person or agent, adding or changing a screen.

## Run it

```sh
pnpm install
pnpm dev
```

Open the address Vite prints. Use the account menu at the bottom of the sidebar to **view as** another fake person. The choice is kept in the browser until you change it.

## The fake school

`packages/fake-data` builds Cedar Hill Academy, a small K–12 school, from a fixed seed, so every run has the same people. The school's "today" is **Wednesday, December 9, 2026**, in quarter 2.

| View as                  | Who                                                                          |
| ------------------------ | ---------------------------------------------------------------------------- |
| Nadia Haddad-Al-Rashidi  | Parent of three: Maryam (grade 2), Abdur-Rahman (grade 7), Layla (grade 10)  |
| Maryam                   | Student, grade 2                                                             |
| Abdur-Rahman             | Student, grade 7                                                             |
| Layla                    | Student, grade 10                                                            |
| Sara Mansour             | Math teacher (the default). Dashboard, classes, calendar, inbox and projects |
| Leila Barakat            | 2nd grade homeroom teacher                                                   |
| Khadija Abdullah-Rahman  | Principal                                                                    |
| Dina Kamal               | Office                                                                       |
| Samir Latif              | Billing: no messages                                                         |

Cedar Hill offers English and Arabic. Add `?languages=en` to the address and reload to try it as an English-only school: the language switch disappears and everyone sees English. Each school sets its `languages` and `defaultLanguage`; a person's saved language outside that list falls back to the default (`schoolLanguage` in the contract).

The data has the hard cases: Arabic names, long names, a family with four children and a child with parents in two homes. Changes you make last until you reload.

**Port in progress.** The data is moving to a new model (`packages/contract/src/schemas.ts`, `packages/fake-data/src/generate.ts`). Today every screen (home, messages, calendar, the class pages, gradebook, attendance, Grades and projects) follows the viewer through it.

## How a screen gets its data

1. The **contract** (`packages/contract`) defines every request and response with Zod and oRPC. The real server will answer the same contract.
2. The **fake server** (`packages/fake-data/src/index.ts`) answers it in the browser and enforces who may see what ([ADR 0007](adr/0007-privacy-defaults.md), #26). It reads the viewer on every call, so View as takes effect at once.
3. Screens call their module's **data hooks** (`modules/<id>/src/hooks.ts`), never the client. The shell's own hooks are in `apps/web/src/core/hooks.ts`. `pnpm check` fails if a screen imports the client.

To add data a screen needs: add a procedure to the contract, answer it in the fake server with a test in `contract.test.ts`, add a hook, then use the hook in the screen.

## Where things go

- `modules/<id>/`: one package per module ([ADR 0005](adr/0005-small-core-everything-else-a-module.md)) with `manifest.ts`, `hooks.ts`, `pages/` and `index.ts`.
- `modules/<id>/src/manifest.ts`: the module's roles and menu entries (`nav`). The shell builds the menu from the manifests (`navFor`), so a person sees only the modules their role uses. An entry with a narrower rule, such as "not Billing", sets `visible`.
- `apps/web/src/router.tsx`: every route, in code (TanStack Router). `apps/web` holds only the shell, the router, providers, translation setup and View as.
- `apps/web/src/locales/`: every string, in English and Arabic. A test fails if Arabic is missing a key ([ADR 0011](adr/0011-translations-with-i18next.md)). Screens not yet ported still have English in place; translate a screen when you change it.
- Styles use logical sides (`ms-`, `pe-`, `start-`, `text-end`) so Arabic mirrors. `pnpm check:rtl` fails on `ml-`, `left-`, `text-left` and similar unless a `physical-ok: <reason>` comment explains it.
- Text people write (messages, announcements, subjects) gets `dir="auto"` on its block, or `<bdi>` when it sits inside a sentence, so Arabic in an English screen (and the reverse) reads in the right direction.
- `packages/ui`: shared components, tokens and the app shell ([design system](design-system.md)).
- Language: the switch saves the choice on the person's account (`core.setLanguage`, #25), and the saved choice wins over the device's stored one when they sign in.

## Known shortcuts

- The fake school and server ship in the app bundle. They go once a real server exists (#6).
- The fake school lives in memory: a page reload resets it. Switching View as keeps it.
- Help opens a placeholder page until the help site arrives (#29).
- The feedback button shows a thank-you but sends the note nowhere yet.
- The Arabic text is machine-drafted. A fluent speaker at the pilot school should review it before families see it.
