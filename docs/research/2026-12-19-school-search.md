# Which search should a school host?

19 December 2026 · [#622](https://github.com/Today20092/school-os/issues/622) · [Communications](../communications/delivery.md)

**Limits.** This is a small, warm PostgreSQL 18.7 experiment on generated data. It measures SQL including planning, excluding transport, sign-in, rendering and concurrent users. The examples already use folded names. The application tests cover normalization, real membership rules and both writing directions. No external search server, OCR engine, language model or screen reader was benchmarked here.

A teacher types part of a name, a mixed Arabic and English name, a misspelling, a command or a phrase from a discussion. One matching record is private and one becomes unavailable halfway through. All three methods use the same records, permission predicate and ten-result limit.

## Reproduce

Run `pnpm db:up`, then pipe [the SQL](search-benchmark.sql) to `docker exec -i school-os-pg psql -X -U postgres -d postgres` as UTF-8. It creates temporary tables inside a rolled-back transaction. Each method runs nine cases once to warm up, then twenty times. A hit means the expected first record or an empty list after revocation. Any forbidden ID anywhere in the returned page fails the run before snippets could be made.

| Method | Correct out of 180 | 95th percentile | Extra index bytes |
|---|---:|---:|---:|
| Literal substring | 140 | 1.48 ms | 0 |
| Simple phrase | 120 | 20.63 ms | 647,168 |
| Substring and word similarity for names, phrase for content | 180 | 27.52 ms | 1,474,560 |

The 10,000-row heap took 688,128 bytes. The hybrid row charges for both indexes on the entire sample. Real records need only the index for their use. These repeated trials exercise timing. The nine distinct queries are too few to predict relevance across a school. No restricted ID returned. The first run at the default word threshold missed `geomtry`. Setting it locally to 0.48 fixed that case. Calibrate against false positives as well as misses.

## Recommendation

Use [PostgreSQL trigram search](https://www.postgresql.org/docs/18/pgtrgm.html) on folded names and approved nicknames, with exact and prefix matches first. Two-character lookups have little index help. Keep short requests bounded, debounce typing and test broad matches. Use [phrase queries](https://www.postgresql.org/docs/18/textsearch-controls.html) for words in order. Staff Hub already checks a phrase against readable posts and separately searches captions, names and decisions. Reuse its current membership and history checks. Run these before scoring, limiting, counting, suggesting a recipient or exposing any snippet. Recheck at the destination.

For [#471](https://github.com/Today20092/school-os/issues/471) and [#474](https://github.com/Today20092/school-os/issues/474), keep available actions in the client so keyboard navigation survives a failed request. Announce the result count and errors, keep focus predictable, use readable labels in either language and preserve arrow-key selection. [#628](https://github.com/Today20092/school-os/issues/628) should measure the whole request on the fake school, including the [School map](https://github.com/Today20092/school-os/issues/683) target of under 150 ms at the 95th percentile. Compare first and top-three accuracy, including refusals, in CI.

A separate [Meilisearch index](https://www.meilisearch.com/docs/learn/relevancy/typo_tolerance) offers typo handling and [tenant filters](https://www.meilisearch.com/docs/learn/security/tenant_tokens). For the same case a school would also have to host and back up another process, refresh or invalidate affected filters on a role change and prevent stale suggestions while updates arrive. A stale copy or outage must fail closed. The SQL experiment does not establish a speed advantage over that engine. Start with the database the school already operates.

## Separate costs

- Queue local extraction on upload. The first implementation accepts text and CSV files and PDFs with a text layer, within the 10 MiB upload limit. Keep up to 256,000 characters per file. Skip PDFs over 100 pages. Give each PDF worker four seconds and a 96 MiB old-generation heap. Limit each process to one active extraction. A sweep retries pending work every five minutes, taking up to 64 files or 15 seconds per school before starting another batch. After three parser timeouts a PDF stays searchable by filename. Storage outages leave work queued without spending a parser attempt. Check the owning record on every read. An unavailable extractor must leave the original file usable.
- Keep [OCR for scans](https://github.com/Today20092/school-os/issues/694) and transcription of audio in separate, bounded background jobs. Measure time per page or minute, index growth, recognition errors in each language and removal after revocation before enabling them. Never send a file to a provider by default.
- Measure optional semantic retrieval separately against the same source-linked questions, including storage, model cost, wrong citations and revocation. Keep lexical search and the permission check independent of AI.

The [application evaluation](2026-12-20-school-map-evaluation.md) measures the selected approach through authenticated procedures. It reports individual and concurrent timings separately.
