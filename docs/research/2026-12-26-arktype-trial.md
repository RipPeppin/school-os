# ArkType in place of Zod: tried and taken back

On 2026-12-26 School OS moved every schema from Zod to ArkType 3 ([PR 1042](https://github.com/Today20092/school-os/pull/1042)) and moved back the same day, the owner's decision. The move worked and passed its checks. It gave nothing anyone would notice, and it slowed the work.

## Measured

On the Windows desktop, with `arktype` and `@ark/aot` 3.0.11.

| | Zod | ArkType |
|---|---|---|
| Check 1,000 person records | 0.56 ms | 0.37 ms |
| Contract load when the server starts | | about 0.2 s longer |
| Web app's main file, gzip | 480.5 kB | 449.4 kB |
| The same with unused endpoint definitions dropped | 448.6 kB | 449.4 kB |
| First web build / repeat | 3 s / 3 s | 19 s / 4 s |
| Demo's server worker, gzip | 639 kB | 913 kB |
| Open pull requests the move put in conflict | | 5 of 10 |

- Checking data was only 1 to 8% of the server's CPU time ([report](2026-12-22-rust-hot-paths.md)), so a faster check changes little.
- The smaller web file came from dropping unused definitions, not from ArkType. `apps/web/build-checks.ts` on the archive branch does it, and it would work with Zod.
- The full CI run took about as long as before.

## Where the code is

The branch [`archive/arktype`](https://github.com/Today20092/school-os/tree/archive/arktype) holds the finished version. Don't delete it or merge it.

To switch again, start from `main` and revert commit `8fa8cf1b` (it took ArkType out), which brings every change back. Expect one conflict, in ADR 0010, where both versions tell this story. Then convert the schemas written since, and compare both versions on the same good and broken data before opening the pull request.

## Traps to expect

- An object whose keys are all optional accepts a list, a `Date` or a `URL`. Saved as print settings, one stopped the whole school from opening. The archive refuses them in `signedIn` (`apps/server/src/access.ts`).
- Checks written at build time report only `code`, `path`, `data`, `expected` and `message`. Form messages that read other fields worked in development and lost their numbers in the built app.
- Building hundreds of checks as the demo's worker started made Safari hang (5 of 40 loads). Writing them at build time fixed it (0 of 100). Short of memory, Safari hangs with either library.
- Reading an `Error`'s code deleted its other fields, because ArkType drops unknown keys from the original.
- In `ark.json`, `optimize: "size"` made the output bigger and the build slower.

## When to look again

If checking data becomes a real share of the server's time, or few pull requests are open and the build cost has gone.
