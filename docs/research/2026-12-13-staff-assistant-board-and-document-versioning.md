# Staff Hub: collaborative AI workspace, document versioning and `pstack` patterns

Question: how should `school-os` combine staff channels, shared AI threads, non-technical document versioning, self-improving skills and ephemeral document rendering so teachers and principals can collaborate without email loops, Git jargon, vendor lock-in or runaway server RAM?

Feeds [#398](https://github.com/Today20092/school-os/issues/398) (Staff channels, work-linked threads, and shared `@Assistant`), [#416](https://github.com/Today20092/school-os/issues/416) (workflow engine evaluation), and [#418](https://github.com/Today20092/school-os/issues/418) (in-app Staff Hub prototype).

Recommendation (the final decisions are made on the map and in [#398](https://github.com/Today20092/school-os/issues/398) / [#416](https://github.com/Today20092/school-os/issues/416)):

- Keep **all durable school state in PostgreSQL per school** ([ADR 0004](../adr/0004-one-database-per-school.md)) plus disk/S3 object storage, keep the **agent streaming SDK** and **model router** behind thin `school-os` interfaces, and run heavy PDF/ArtCraft rendering in **ephemeral microVMs** (`0 MB` idle RAM).
- Model collaborative documents as **immutable PostgreSQL snapshots with a `parent_version_id` link** presented in plain school language (**Private Draft → Shared `v1`/`v2`/`v3` → safe parallel drafts `2a`/`2b` → side-by-side Compare & Combine → Principal-only Final Approval**).
- Adopt the MIT-licensed transparency, catch-up and self-improvement patterns from [`backnotprop/pstack`](https://github.com/backnotprop/pstack) (`show-me-your-work`, `ketchup`, `reflect`, `correct`) and [`NousResearch/hermes-agent`](https://github.com/NousResearch/hermes-agent) (`skills/`, `skills.write_approval`, `MEMORY.md`, `USER.md`) **natively in TypeScript and PostgreSQL** rather than deploying a separate Python/SQLite service per school.
- Validate the screens, role boundaries and phone layout inside the real `school-os` app on seeded fake data ([#418](https://github.com/Today20092/school-os/issues/418)) before wiring live LLM keys or sandboxes.

## Not verified

Everything below was read from upstream repositories, documentation and prior issue specs as of 2026-12-13, not yet benchmarked or deployed in production:

- **Cloudflare Jev (`typesafe/jev`) pricing, quotas and K-12 data retention / DPA terms.** Must be verified directly with Cloudflare and TypeSafe AI before routing any text that could contain student-identifying information ([privacy rules](../privacy.md)).
- **TanStack AI v1 stability at build time.** Durable Streams, interrupts and AG-UI multi-user reconnect behaviour have not been tested against `school-os`'s Hono + oRPC server; re-evaluate stability against Vercel AI SDK when backend implementation begins.
- **ArtCraft headless rendering on Linux KVM microVMs.** Boot latency (reported as 1–3 s for Docker Sandboxes `sbx`), memory ceiling, font rendering and PDF/vector export fidelity inside a headless Linux microVM have not been measured on a real host.
- **Workflow engine durability (`pg-boss` vs. Effect 4 vs. DBOS).** Tracked separately in [#416](https://github.com/Today20092/school-os/issues/416) and not benchmarked here.
- **In-app Staff Hub UX fit.** Navigation placement, 390 px phone layout, parallel-draft conflict resolution and change-trail readability are untested with real users until the [#418](https://github.com/Today20092/school-os/issues/418) prototype is exercised on desktop and mobile.

## 1. How the 4 architecture layers connect

Staff Hub separates durable school state, model streaming, model routing and disposable rendering compute into four clean layers so no single vendor, AI framework or background rendering process can lock in or destabilize a school's server.

| Layer | Responsibility | Direction (behind `school-os` interfaces) |
|---|---|---|
| **1. Permanent store** | Channels, topics, threads, immutable document versions (`v1`/`v2`/`2a`/`2b`), append-only decision trails, school roles/RBAC, workflow state, Markdown `skills/`, `MEMORY.md` and `USER.md` | **PostgreSQL per school** ([ADR 0004](../adr/0004-one-database-per-school.md)) + local disk or S3-compatible file storage |
| **2. Agent SDK & streaming** | Streams replies to shared multi-user threads, tool calls, provider-agnostic model switching (Anthropic, Google, OpenAI, etc.) | **Vercel AI SDK** (Apache-2.0, safest mature default today) vs. **TanStack AI** (Durable Streams + human interrupts + AG-UI; matches `school-os`'s TanStack stack) behind one `school-os` adapter |
| **3. Level 1 Model Router** | Picks `Fast` (e.g., Haiku/Flash) vs. `Strong` (e.g., Sonnet/Opus) models and screens prompts for accidental student PII before external calls | **Skill-tier defaults + fast TypeScript triage** by default (zero extra servers); optional **Cloudflare Jev** (`typesafe/jev`) decision model or self-hosted **LiteLLM** (MIT) multi-school gateway |
| **4. Disposable compute** | Heavy graphic, vector, template and PDF rendering (ArtCraft, fixed print templates, headless browser) with **0 MB idle RAM** | **Ephemeral Docker microVMs via Docker Sandboxes (`sbx` / KVM on Linux)**: boot in ~1–3 s, mount school templates, write outputs back to `school-os`, destroy immediately |

### Request flow across layers

1. **Permission & context load (Layer 1):** When a staff member `@mentions` a named bot (such as `@DesignBot` or `@NewsletterBot`) in a work-linked thread, `school-os` checks the server-enforced role/channel allowlist and school spend cap first, then loads only the active thread, target document snapshot, matched skill (`skills/*.md`) and relevant `MEMORY.md` entries from that school's PostgreSQL database.
2. **Routing & privacy gate (Layer 3):** The `ModelRouter` checks the skill's declared tier (`fast` vs. `strong`). For open-ended turns, a cheap structured triage call selects the model tier and checks for unintended student data. Schools or multi-school hosts that want calibrated low-latency routing/guardrails can swap in Cloudflare's `typesafe/jev` decision model (which evaluates typed `noul` yes/no, `choice` and `score` questions in a single parallel pass using RLCD-calibrated probabilities) or route through self-hosted LiteLLM for per-school virtual keys, spend limits and provider failover.
3. **Streaming turn (Layer 2):** The agent adapter streams tokens and structured step progress to every viewer in the shared thread, attributing every bot message as `"AI, asked by <name>"`. Keeping Vercel AI SDK and TanStack AI behind one `school-os` interface lets `school-os` start on Vercel AI SDK's mature provider ecosystem while preserving a clean path to TanStack AI's Durable Streams if v1 proves solid at build time.
4. **Ephemeral rendering (Layer 4):** When a turn needs to compile a worksheet, flyer or newsletter PDF (ArtCraft or HTML/CSS print template), `school-os` starts an ephemeral microVM via Docker Sandboxes (`sbx` over KVM on Linux). Each sandbox runs with its own kernel, deny-by-default network policy, proxy-injected secrets (API keys never enter the VM) and mounted read/write job inputs. Once the rendered artifact is written back to Layer 1 and attached to the new immutable snapshot, the microVM is destroyed immediately, leaving `0 MB` idle RAM and zero lingering Chromium/ArtCraft processes.

Workflow durability for multi-day scheduled runs (e.g., remind staff → wait for replies → AI draft → Principal approval → publish) stays in Layer 1 behind a plain TypeScript interface; whether that runs on `pg-boss` + a state table, Effect 4 or DBOS is decided in [#416](https://github.com/Today20092/school-os/issues/416).

## 2. Collaborative document versioning without Git jargon

### The problem: the email middleman loop

When a principal and a coordinator collaborate on a report, newsletter or printable using email and personal AI accounts, one person becomes a human relay: copy feedback from email into a private AI chat, export a new PDF, email it back, wait for edits, and repeat. Earlier versions get lost across inbox threads, two people editing at once overwrite each other, and nobody is sure which attachment is final.

### Lifecycle in plain school language

Under the hood, every revision is an **immutable snapshot row in PostgreSQL** linked to stored editable source + rendered PDF files and a `parent_version_id` column (a Git-like DAG). Staff never see words like "commit", "branch", "rebase" or "merge conflict":

1. **Private Draft:** An editor iterates privately with `@Assistant` until a document is ready to share. Viewers and Reviewers cannot see messy early scratch drafts.
2. **Shared snapshots (`v1`, `v2`, `v3`…):** Clicking **Share as `v1`** makes an immutable snapshot visible to everyone in the linked topic/channel. Subsequent sequential edits publish `v2`, `v3`, and so on.
3. **Automatic safe parallel forks (`Draft 2a` / `Draft 2b`):** If two co-authors edit `v2` concurrently (or an editor deliberately clicks **Start a separate draft**), neither overwrites the other. Because each snapshot references `parent_version_id = v2`, `school-os` automatically stores both as sibling drafts (`Draft 2a` and `Draft 2b`) and surfaces a banner prompting a combine step.
4. **Side-by-side Compare & 3-way Combine (`→ v3`):**
   - Edits in different sections or pages combine cleanly without manual work.
   - Overlapping edits to the same paragraph or block show a simple 3-way choice: **Keep mine**, **Keep theirs**, or **Let `@Assistant` blend both**.
   - Saving the combined result creates `v3` (recording both parent IDs). Earlier snapshots (`v1`, `v2`, `2a`, `2b`) remain intact for one-click inspection or rollback.
5. **Principal-only Final Approval:** Only an **Approver** can stamp a snapshot **Approved / Final** and unlock publishing (to parents, print queue or website). Any edit after approval starts a new draft (`v4`) rather than mutating the signed-off record.

### Role permissions

| Capability | Viewer | Reviewer | Editor / Co-Author | Approver (Principal) |
|---|---|---|---|---|
| See Private Drafts | No | No | Own & co-authored | Only once shared (or if co-author) |
| Read shared versions (`v1+`) & download PDFs | Yes | Yes | Yes | Yes |
| Comment on sections & suggest edits | No | Yes | Yes | Yes |
| Ask `@Assistant` for edits & publish new versions | No | No | Yes | Yes |
| Create, compare & combine parallel drafts (`2a`/`2b`) | No | No | Yes | Yes |
| Stamp **Approved / Final** & unlock publishing | No | No | No | Yes |

## 3. Patterns adopted from `backnotprop/pstack` (MIT) and Hermes Agent (MIT)

### Four skills adapted from `backnotprop/pstack`

Verified directly from [`backnotprop/pstack`](https://github.com/backnotprop/pstack) (MIT), a harness-neutral mirror of [`cursor/plugins/pstack`](https://github.com/cursor/plugins/tree/main/pstack):

1. **`show-me-your-work` → Append-only decision & change trail:**
   - Upstream format is a single TSV log with six single-line columns: `ts` (ISO 8601), `phase`, `decision`, `why` (plain words, no jargon), `evidence` (pointer such as a link, snapshot ID or artifact path, never prose) and `result`.
   - **Append-only rule:** history is never edited or deleted; a wrong call or reverted edit gets a new superseding row so principals and admins can trace what actually happened. Any TSV/CSV export sanitizes cells starting with `=`, `+`, `-` or `@` to prevent spreadsheet formula injection.
   - **Transcript audit & cross-model review:** upstream audits each run's log against its actual transcript before handoff and supports a second-vendor model reading the trail + transcript to emit an **"Attention"** section flagging unsupported claims, skipped checks or risky choices. In `school-os`, the PostgreSQL change trail backs every document version and workflow run, with optional cross-model "Attention" flags on high-stakes documents (parent newsletters, annual reports).
2. **`ketchup` → "Catch Me Up" summary cards:**
   - Read-only catch-up in plain spoken English (no hashes, internal IDs or tool jargon) summarizing what changed since a user last opened a channel or document, visuals first where screenshots/diffs exist.
   - Lists every pending approval or decision waiting on that user with enough context (what changes, evidence, risk and a clear recommendation) to decide directly from the card without hunting through 40 messages.
3. **`reflect` → Transcript-mined skill proposals:**
   - Reads recent conversation transcripts as **untrusted data** (never executing instructions embedded inside them) to extract durable lessons: rules that will still hold in six months, change future behaviour and map to an existing skill.
   - Separates findings into three explicit buckets: **Accepted** (problem, concrete diff, target skill), **Rejected** (with reason) and **Backlog** (anything a code check or template should enforce instead of prompt prose), and **waits for human approval** before modifying any skill.
4. **`correct` → Structural fixes before prompt prose:**
   - Groups recurring mistakes into classes (once a mistake happens twice) and fixes each class at the highest structural level that works:
     1. **Architecture & fixed templates** (make the wrong output impossible, e.g., lock margins, school logo placement and K–5 Name/Date headers in the template itself).
     2. **Types, schema validation & automated checks** (fail deterministically when a constraint breaks).
     3. **Behaviour tests** (verify real rendered outputs and role boundaries).
     4. **Docs / prompt instructions last** (only for judgment calls, because prompt text alone can be missed).
   - Pairs each rule with what enforces it so recurring staff corrections permanently shrink over time.

### Hermes Agent concepts, built natively in TypeScript + PostgreSQL

[`NousResearch/hermes-agent`](https://github.com/NousResearch/hermes-agent) (MIT) demonstrates a clean self-improving workspace model: versioned Markdown `skills/`, an explicit `skills.write_approval` human approval gate before skills mutate, an editable `MEMORY.md` file, per-user `USER.md` preferences, and memory-aware scheduled runs.

**Recommendation: adopt Hermes Agent's file/gate model natively inside `school-os` (TypeScript + PostgreSQL) rather than running a Hermes Python/SQLite sidecar per school:**

- **One stack ([ADR 0010](../adr/0010-typescript-backend.md)):** avoids running and upgrading a second Python runtime alongside Node/Hono on small school servers.
- **One authority ([ADR 0004](../adr/0004-one-database-per-school.md)):** skills, `MEMORY.md`, `USER.md`, document versions and approvals live in the same transactional per-school PostgreSQL database and follow the same backup/restore path (`school-os backup` / `restore`).
- **One RBAC boundary:** Hermes has allowlists and approval hooks, not native school roles (Principal, Editor, Reviewer, Teacher, Office). Keeping skill writes and document approvals inside `school-os` eliminates split permission enforcement.

### Companion UI, bot and workflow references

- **[`pingdotgg/t3code`](https://github.com/pingdotgg/t3code) (MIT):** cherry-pick thread UI patterns into `@school-os/ui` (message composer, inline quotes, PDF/file previews and links, cross-thread links, streaming AI replies, collapsible tool/progress steps). Do not pull in its local developer runtime or single-user host assumptions.
- **[`Today20092/t3code#1`](https://github.com/Today20092/t3code/issues/1):** named long-lived bots, editable Markdown memory loaded selectively per request, server-enforced "who can ask" allowlists, scoped tickets, watch-only mode by default for automated workflows and post-job lesson capture.
- **[`stablyai/orca`](https://github.com/stablyai/orca) (MIT, Orca Bots):** named team bots with role allowlists and scoped permissions, hosted on the school server instead of a developer's personal computer.
- **[`vercel/board`](https://github.com/vercel/board) (Apache-2.0, compatible with AGPL-3.0):** channels, threads, task states and `"AI · asked by <name>"` attribution, extended with document versions and `"Approved by <person>"`.

### Alignment with `school-os` principles and privacy

- **Small core, optional module ([ADR 0005](../adr/0005-small-core-everything-else-a-module.md)):** Staff Hub is a staff-only module that a school can toggle off without breaking `messages`, `announcements` or external connectors (such as an optional Zulip bridge).
- **Code does the math, AI explains it:** for School/Class Pulse views, deterministic SQL computes attendance, quiz misses and schedule clashes first; the AI only explains patterns and proposes next actions (such as opening a reteach worksheet thread).
- **Privacy gate ([`docs/privacy.md`](../privacy.md)):** rollout starts with printables and newsletters (no student-identifying data). Student-level Pulse summaries stay disabled until a school has an active no-training K-12 vendor agreement.

## 4. Open UX & technical questions for the #418 in-app prototype

These questions are intentionally left open to resolve by clicking through the real `school-os` screens in [#418](https://github.com/Today20092/school-os/issues/418) on desktop and mobile (via Tailscale preview):

1. **Navigation placement:** Should Staff Hub be one top-level sidebar entry with internal tabs (`Threads`, `Documents`, `Workflows`, `Skills & Memory`, `Pulse`), or split into separate sidebar items?
2. **390 px phone layout:** How should document preview, shared thread, version history and the primary **Approve** / **Catch Me Up** actions stack or switch on a narrow phone screen so principals can review and approve without horizontal scrolling or buried buttons?
3. **Automatic vs. explicit branching:** Should parallel drafts (`2a`/`2b`) appear *only* automatically when two co-authors edit the same version concurrently, or should editors also get an explicit **"Try a separate draft"** button for intentional experiments?
4. **Visual PDF & ArtCraft diffs:** Text diffs work for Markdown letters, but worksheets and flyers have visual layout changes. How should page-by-page image diffs sit alongside the plain-English `show-me-your-work` trail so non-technical staff see what moved at a glance?
5. **Cross-model review gate:** For high-stakes outputs (weekly parent newsletter, annual survey report), should an automated second-vendor model review run before the Principal approval gate to surface **"Attention"** flags (unsupported numbers, tone, missing dates), or stay opt-in per workflow?
6. **Canonical editable source format:** What single source format backs versioned school documents: structured JSON/Markdown fed into a fixed template, HTML/CSS print templates, ArtCraft `.vectorcraft` files, or a discriminated union by document kind?
7. **Memory & skill scoping:** What is the clearest boundary for staff between school-wide rules (`MEMORY.md`), task-specific instructions (`skills/*.md`) and personal style preferences (`USER.md`) so rules do not conflict or duplicate?

## Sources

- `backnotprop/pstack` (MIT mirror of `cursor/plugins/pstack`): https://github.com/backnotprop/pstack (`MIRROR.md`, `skills/show-me-your-work/SKILL.md`, `skills/ketchup/SKILL.md`, `skills/reflect/SKILL.md`, `skills/correct/SKILL.md`)
- Upstream `cursor/plugins/pstack`: https://github.com/cursor/plugins/tree/main/pstack
- `NousResearch/hermes-agent` (MIT): https://github.com/NousResearch/hermes-agent
- `pingdotgg/t3code` (MIT): https://github.com/pingdotgg/t3code
- `Today20092/t3code#1` (Bots & Workflows spec): https://github.com/Today20092/t3code/issues/1
- `stablyai/orca` (MIT, Orca Bots): https://github.com/stablyai/orca
- `vercel/board` (Apache-2.0): https://github.com/vercel/board
- Vercel AI SDK (Apache-2.0): https://ai-sdk.dev/
- TanStack AI: https://tanstack.com/ai
- Cloudflare Workers AI & TypeSafe AI `typesafe/jev`: https://developers.cloudflare.com/workers-ai/, https://typesafe.ai/
- LiteLLM (MIT): https://github.com/BerriAI/litellm
- Docker Sandboxes (`sbx` microVMs / KVM): https://docs.docker.com/ai/sandboxes/
- `school-os` tracking issues: [#398](https://github.com/Today20092/school-os/issues/398), [#416](https://github.com/Today20092/school-os/issues/416), [#418](https://github.com/Today20092/school-os/issues/418)
