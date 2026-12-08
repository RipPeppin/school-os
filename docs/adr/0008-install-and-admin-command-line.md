# One Docker image and an admin command line built for people and agents

A school installs school-os as one Docker image and one Compose file (app, PostgreSQL, backups) and runs it with one admin command line. We chose a command line plus a skill over an admin MCP server first, because coding agents already have a shell, a CLI costs no context until called, and the same commands serve a person at a terminal. An admin MCP server can come later, as a thin layer over the same core.

The command line is designed for agents as well as people (the `agent-facing-tools` skill):

- **Jobs, not endpoints.** The commands match what an admin types: `install`, `doctor` (is everything healthy, and what to do if not), `backup`, `restore`, `upgrade`, `export`. Each job is one command.
- **Plan, then apply.** `upgrade`, `restore` and anything else hard to undo show a plan first and apply only that plan. Every upgrade takes a backup first and rolls back automatically if it fails, so a school is never left stuck.
- **Machine-readable.** `--json` on every command prints one JSON document with stable field names. Failures print `{"reason", "message", "next"}`: a stable code to branch on, a plain sentence, and the command that fixes it. Exit codes are documented.
- **Unattended.** No prompts without a terminal; `--yes` for confirmations; `--wait` instead of polling; idempotency keys so a retried command runs once.
- **Self-describing.** `--help` on every command with one runnable example, generated from the same definitions as the behaviour, plus an operator `AGENTS.md` and a skill shipped with each release, matched to its version.

Backups go to any S3-compatible storage (Cloudflare R2, AWS S3, Backblaze B2), continuously, so a database can be restored to any minute.
