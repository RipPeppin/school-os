# Frontend stack: React SPA, TanStack, shadcn on Base UI, one monorepo

The screens are a React single-page app built with Vite, using TanStack Router, Query, Table, Virtual, Form and Charts. Components come from shadcn, copied into a shared `packages/ui` in one monorepo, on the Base UI primitives. We chose a plain app over a server-rendered framework because almost every screen is behind a login and interactive. We chose shadcn because its code is ours to change: a later swap of primitives touches one package, and it handles right-to-left layouts.

Screens use TanStack Form only through the shared form module in `packages/ui` ([when to use it](../design-system.md#forms), issue 982), so every form checks, speaks and moves to a mistake the same way.

## Considered Options

- **TanStack Start**: stable, but we don't need server rendering for logged-in screens. Add it only if public pages need it ([research](../research/2026-12-08-tanstack-start-as-server.md)).
- **UI SDK instead of Base UI**: still beta. Revisit at 1.0 ([research](../research/2026-12-08-laravel-rust-ui-sdk-oxc.md)).
- **shadcn `Chart` (Recharts)**: rejected for TanStack Charts, which is more customizable.
- **Astro for the app**: built for content sites, not interactive apps. Starlight is still a candidate for the help site (#29).
