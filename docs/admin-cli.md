# The admin command line

`school-os` installs, migrates, backs up, restores and upgrades a school-os server ([ADR 0008](adr/0008-install-and-admin-command-line.md)). It is built for people and agents alike. In this repo, run it as `pnpm school-os <command>`. It reads `CONTROL_DATABASE_URL`, and for backup manifests the same file-storage settings as the server (`S3_BUCKET` or `FILE_STORAGE_DIR`).

| Command | What it does |
| --- | --- |
| `install` | Creates the control database if it is missing, and migrates it. |
| `add-school --id oak --hostname oak.example.org --name "Oak School" [--database-url …]` | Creates the school's own database ([ADR 0004](adr/0004-one-database-per-school.md)), migrates it, and registers it. The database defaults to `school_os_<id>` on the control database's server. |
| `migrate` | Migrates the control database and every school database. |
| `backup [--school oak] [--dir backups]` | Writes one JSON file per school: every table's rows plus the list of its stored files. The files stay in storage. |
| `restore --file backups/oak-….json --yes` | Replaces that school's data with the backup. Without `--yes` it refuses. |
| `upgrade [--dir backups]` | Backs up every school, migrates, and restores every school from those backups if any migration fails. |
| `revoke-sessions [--school oak]` | Incident step 1 ([privacy rules](privacy.md#breach-response-plan)): every session and key issued before now stops working. |
| `admin grant-principal --school oak --person p-1 --reason "ticket 42"` | Gives a locked-out person Principal access. |

- **`--json`** on every command prints one JSON document. A failure prints `{"reason", "message", "next"}`: a stable code, a plain sentence, and the command that fixes it.
- **Exit codes:** `0` done, `1` failed (see `reason`), `2` bad usage.
- **Logged:** `migrate`, `backup`, `restore`, `upgrade`, `revoke-sessions` and `grant-principal` write a `host.accessed` entry to each school's audit log, with the command as the reason. `grant-principal` also writes `permissions.changed`.
- **Restore needs a PostgreSQL superuser** (it loads rows with foreign-key checks off). Backups restore into the current schema by column name, so an older backup restores into a newer server.
- Not built yet: `doctor`, `export`, plan-then-apply previews, continuous S3 backups, and idempotency keys. Sessions don't exist yet (#109); sign-in must reject sessions older than the school's `sessions_revoked_at`.
