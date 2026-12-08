# Versioning and releases

Writing this policy does not change a version, create a tag or deploy anything.

## What people depend on

school-os is an application that schools run, either on their own server or on a hosted one. Compatibility means:

- **School data survives every upgrade.** Grades, attendance, messages, files and settings written by an older version open in a newer one. Database migrations run on upgrade and never lose data. Moving from a newer version back to an older one is supported only by restoring the backup the upgrade takes first.
- **Admins and agents can upgrade without reading code.** The admin command line (install, upgrade, backup, restore, rollback) and its `--json` output keep working across minor versions.
- **Integrations keep working.** The public API, webhooks, calendar feeds, exports (CSV, OneRoster) and module manifests keep their shape within a major version.
- **Module manifests** are a contract with module authors from 1.0 on.

Fixing a wrong calculation (for example, a grade average) is not a break, but release notes must say what changed and why.

## Where the version lives

There is no application code yet, so there is no version. When code starts, the version in the root `package.json` is the only source. Git tags are `v` plus that version, for example `v0.3.0-alpha.1`. A tag with a hyphen is a prerelease.

## Version numbers

[Semantic Versioning 2.0.0](https://semver.org/), applied to the contract above. Take the highest bump any change in the release needs.

While the major version is `0`:

- A fix that keeps data, the admin command line and integrations working: patch, `0.4.0` → `0.4.1`.
- New behaviour, or a new module: minor, `0.4.1` → `0.5.0`.
- A break in the admin command line, an integration or a manifest: also minor, and the release notes explain how to recover. Data is still never lost: every upgrade migrates it.

From `1.0.0`, a break means a new major version with a migration guide.

Released versions never change. Different contents get a new version.

## Stages

| Stage | Version | Who uses it | What it promises |
| --- | --- | --- | --- |
| Alpha | `0.y.z-alpha.N` | Developers and agents, fake data only | Nothing. Core features are still being built. |
| Pilot | `0.y.z-alpha.N` or `-beta.N` | The pilot school: a few teachers and their families, alongside the old tools | Data is kept and backed up. A feedback button is on every screen. |
| Beta | `0.y.z-beta.N` | The whole pilot school, then a few other schools | The pilot modules are complete. Upgrades are tested with a restore. |
| Release candidate | `1.0.0-rc.N` | Same as beta | Proposed 1.0, waiting on final checks. |
| Stable | `1.0.0` and later | Any school | The contract above is maintained. Known limits are listed in the release notes. |

The pilot is a stage of use, not a version suffix: a pilot build carries whichever suffix fits how complete it is. The feedback button stays on every screen until beta ends.

Stages are not a required sequence. Release `1.0.0` when the documented purpose is ready and the owner accepts maintaining the contract.

## Prepare a release

The release tooling does not exist yet. When it does, this section names the real commands.

1. Choose a reviewed `main` commit. Set an unused version in `package.json` and the lockfile.
2. Write release notes: what changed, any migration or recovery steps, and known limits.
3. Run the project's checks (types, lint, tests) and an upgrade test that restores a backup of the previous version. Say which checks did not run.
4. Check that the tag suffix matches the stage.
5. Publish only when the owner asks. Afterwards, confirm the published image and release page show the new version.
