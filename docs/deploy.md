# Deploying school-os

A school-os install is one Docker image and one Compose file ([ADR 0008](adr/0008-install-and-admin-command-line.md)): the app, PostgreSQL, Caddy for HTTPS, and a backup service. One install can serve several schools, each on its own host name with its own database ([ADR 0004](adr/0004-one-database-per-school.md)).

Status: **beta**. Read [Known gaps](#known-gaps) before you put a school on it.

## What you need

- A Linux server with Docker and the Compose plugin: 2 GB of memory and 20 GB of disk is enough for one school. `compose.yaml` caps each service's memory, CPU and processes to fit that size, rotates container logs at 3 files of 10 MB, and runs every container with a read-only root filesystem and no extra privileges. On a larger server, raise the limits under each service's `deploy.resources`.
- A host name for each school (for example `school.example.org`), with DNS pointing at the server.
- Ports 80 and 443 open to the internet, so Caddy can get certificates.
- For staff sign-in: a Google OAuth client. An SMTP account: the server won't start without one, because it sends parents their sign-in links by email.

### Shared hosts

Set `MAX_SCHOOL_POOLS` in `.env` to the number of schools on the host if it serves eight to
twelve. The app sets aside a connection for each school's Staff Hub listener and gives its
query pool a share of the remaining connection budget. Keep the default of seven on smaller
installs. Use a separate server for additional schools once you reach twelve on one installation.

On a **2 CPU, 4 GiB** host, start with up to three schools of about 150 students each.
In the [hosted load test](development.md#hosted-school-capacity), three schools had no
failed calls and a 1.4-second morning read p95. Seven had no failed calls but a
24-second morning read p95. Twelve had timeouts, and in one of two runs a single busy
school made 183 of 596 calls from the other schools fail.

The test gave the app 2 GiB of memory and PostgreSQL just under 2 GiB, more than the 768 MB
and 512 MB that `compose.yaml` allows them. On a shared host, raise the `memory` limits of
`app` and `db` in `compose.yaml`, then repeat the test on the intended server size before
adding schools. Check failed calls and peak memory as well as latency. Move schools to
another host or add CPU and memory when the busiest school day exceeds the response time you
need or leaves too little memory for backups and other services.

## First install

1. Copy the repository (or just `Dockerfile`, `compose.yaml`, `Caddyfile` and `.env.example` plus the source) to the server.
2. Make the settings file and fill it in:

   ```sh
   cp .env.example .env
   openssl rand -hex 32   # use for POSTGRES_PASSWORD
   openssl rand -hex 32   # use for BETTER_AUTH_SECRET
   ```

   Set `SCHOOL_HOSTNAMES` to the school's host name. Each setting is explained in `.env.example`. Keep a copy of `.env` in a password manager: you need it if [the server is lost](#if-the-server-is-lost).
3. Build and start:

   ```sh
   docker compose up -d --build
   docker compose logs -f app   # wait for "school-os server on http://localhost:3000"
   ```

   The app creates its control database on first start.
4. Add the school and its first Principal:

   ```sh
   docker compose exec app school-os add-school --id oak --hostname school.example.org --name "Oak School"
   docker compose exec app school-os add-principal --school oak --email head@example.org --given-name Sara --family-name Haddad
   docker compose exec app school-os doctor
   ```

5. Open `https://school.example.org`. The Principal signs in with Google or an email link, then imports students and families on the **Import** screen (the CSV template is there).
6. Set the school's year with a setup file: its time zone, grading periods, staff, classes, each class's teachers and grade categories, and who is enrolled. The format is in [the setup file](setup-file.md). Students must already be imported; setup matches them by name and grade.

   ```sh
   docker compose exec -T app sh -c 'cat > /tmp/setup.json' < setup.json
   docker compose exec app school-os setup --school oak --file /tmp/setup.json
   ```

   A file with any problem saves nothing and lists every problem. Running the same file again changes nothing, so fix it and re-run.

Nobody can create their own account. A sign-in works only when its email belongs to a person already in that school.

## Sign-in setup

- **Google** (staff on Google Workspace): in Google Cloud Console, create an OAuth client of type *Web application*. Add `https://<host name>/auth/callback/google` as an authorised redirect URI for every school host name. Put the ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
- **Google Classroom import** (optional, #22): lets a teacher import their own Classroom class (work and grades) into a section they teach, and the principal into any section. It is off unless `GOOGLE_CLASSROOM_IMPORT=on`, and needs the Google sign-in client above. In the same Google Cloud project, enable the **Google Classroom API** and add these read-only scopes to the OAuth consent screen: `classroom.courses.readonly`, `classroom.rosters.readonly`, `classroom.profile.emails` and `classroom.coursework.students.readonly`. A teacher connects once from the import screen (Google asks them to agree); school-os stores the token with their sign-in account and asks for offline access, so it can refresh it. If Google refuses a refresh, the screen asks the teacher to connect again. Classroom scopes are sensitive: an Internal client (only the school's Workspace accounts) needs no Google verification; an External one does.
- **Email link** (parents without Google): set `SMTP_URL` and `MAIL_FROM`. Both are required: in production the server refuses to start without `SMTP_URL`, rather than print sign-in links to its log.
- **Feedback** (optional): set `HOST_EMAIL` to get a short email each time someone uses the feedback button. The email names the school only; read the notes with `school-os feedback`.
- The development "View as" picker is never available on a production server.

## Day to day

| Task | Command |
| --- | --- |
| Health check | `docker compose exec app school-os doctor` |
| Logs | `docker compose logs -f app` |
| Back up now | `docker compose exec app school-os backup --dir /backups` |
| Are the backups healthy? | `docker compose exec backup school-os backup-status --dir /backups` |
| List backups | `docker compose exec app ls -l /backups` |
| Restore a school (stops the server first) | `docker compose stop app && docker compose run --rm app school-os restore --file /backups/<file>.json --yes && docker compose start app` |
| Export a school's data | `docker compose exec app school-os export --school oak --dir /backups` |
| Sign everyone out (incident) | `docker compose exec app school-os revoke-sessions` |
| Read feedback-button notes | `docker compose exec app school-os feedback --school oak` |

All commands are in [the admin command line](admin-cli.md).

## Upgrading

An install made before PostgreSQL 19 needs [one manual step](#moving-from-postgresql-18-to-19) first.

```sh
git pull
docker compose up -d --build
```

On a start where a school has new migrations, the app first backs up each school, runs them one school at a time, and stops at the first that fails. It restores the schools it reached from that backup; the others never changed. A start with nothing to migrate backs nothing up.

If the app doesn't come back, check `docker compose logs app`. After `Upgrade failed`, no school is served, and Docker keeps restarting the app, which tries again and writes another backup each time. Stop it, then run the release you had before, which the schools still match:

```sh
docker compose stop -t 600 app   # time to finish putting a school back
git checkout <old commit>
docker compose up -d --build
```

### Moving from PostgreSQL 18 to 19

A new PostgreSQL major version can't read the old version's data folder, and `school-os upgrade` migrates schemas, not PostgreSQL itself. You move the data once: dump it, then load it into an empty 19 cluster. The school is offline meanwhile.

If you skip this and start the new release, the `db` container keeps restarting with `there appears to be PostgreSQL data in: /var/lib/postgresql/18/docker`, the app doesn't start, and the data is untouched. Follow the steps below from there.

Run them in order, in the install's folder, and stop at the first one that fails. You need free disk for a second copy of the database and the dump.

1. Stop everything that writes, and keep the database running. Then get the new release:

   ```sh
   docker compose stop app backup caddy
   git pull
   docker compose build
   ```

   If the database is not running (you already started the new release), go back first: `git checkout <old commit> && docker compose up -d db`, run step 2, then `git checkout main`.

2. Dump every database, with PostgreSQL 19's `pg_dumpall` reading the running 18 server. The file holds all personal data and password hashes, so keep it private and outside the install folder, where an image build can't pick it up:

   ```sh
   umask 077
   docker compose run --rm -T --no-deps db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dumpall -h db -U postgres' > ~/school-os-pg18.sql &&
     tail -n 5 ~/school-os-pg18.sql | grep 'database cluster dump complete'
   ```

3. Copy the 18 volume aside, and only then remove the original:

   ```sh
   docker compose down &&
     docker volume create school-os_pgdata18 &&
     docker run --rm -v school-os_pgdata:/from:ro -v school-os_pgdata18:/to postgres:19.0-alpine cp -a /from/. /to/ &&
     docker volume rm school-os_pgdata
   ```

4. Start an empty 19 database and load the dump. The new cluster already has the `postgres` role, so that one line is left out; any other error stops the load. The first line checks again that the dump is complete, because `psql` reports success on a file cut short:

   ```sh
   tail -n 5 ~/school-os-pg18.sql | grep -q 'database cluster dump complete' &&
     docker compose up -d --wait db &&
     sed '/^CREATE ROLE postgres;$/d' ~/school-os-pg18.sql | docker compose exec -T db psql -q -U postgres -v ON_ERROR_STOP=1 &&
     docker compose exec -T db psql -U postgres -Atc 'select datname from pg_database order by 1'
   ```

   Check that the list names `school_os_control` and one database for each school, as before the move. Only then start the rest, which migrates whatever it finds:

   ```sh
   docker compose up -d
   docker compose exec app school-os doctor
   ```

   If the load fails, run `docker compose down && docker volume rm school-os_pgdata`, fix the cause, and repeat this step.

5. Sign in and check the school's data. After a week or two of normal use, delete the old copy and the dump: `docker volume rm school-os_pgdata18 && rm ~/school-os-pg18.sql`.

**Going back to 18:** check out the old commit, then copy the old volume back. Anything written since the move is lost.

The first line checks that the saved copy holds an 18 database; without it, stop, because the commands after it would start an empty one.

```sh
docker run --rm -v school-os_pgdata18:/v:ro postgres:19.0-alpine test -f /v/18/docker/PG_VERSION &&
  docker compose down && docker volume rm school-os_pgdata &&
  docker compose create db &&
  docker run --rm -v school-os_pgdata18:/from:ro -v school-os_pgdata:/to postgres:19.0-alpine cp -a /from/. /to/ &&
  docker compose up -d --build
```

## Backups

- The `backup` service runs `school-os backup-run` every hour, which does whatever is due:
  1. Backs up each school whose newest backup is over a day old. A failed one is tried again the next hour, and doesn't stop the others.
  2. Deletes copies older than `BACKUP_KEEP_DAYS` (14 by default), only once every school has a new one.
  3. Sends an encrypted copy [off the server](#backups-off-the-server), if you set that up.
  4. Once a week, restores the newest backups into a scratch database, from the off-server copy if there is one. It counts every table's rows, checks every uploaded file is there, and deletes the scratch database. No school is touched.
  5. Checks that at least 10% of the disk is free.
- When a check fails, `HOST_EMAIL` gets an email, again each day while it lasts, and once more when all is well. Emails name schools and checks, never people. [What to do about each one](#when-a-backup-check-fails).
- `school-os backup-status --dir /backups --json` says when each part last worked, and fails with the reason if anything is wrong. `docker compose ps backup` shows the same as `healthy` or `unhealthy`.
- An app start writes a backup too when it has migrations to run.
- Each backup file is written to a temporary `.partial` file and renamed when complete, and ends with a SHA-256 checksum. A restore refuses a file that is damaged, edited or cut short. Each file also records the school's host name, so a lost control database can be rebuilt with `add-school`.
- Each backup also copies the school's uploaded files to `/backups/files/<school>/`, only the new ones each time. A copy is removed only when no kept backup lists its file, so restoring any backup from the last `BACKUP_KEEP_DAYS` finds its files. A restore puts back any listed file that storage has lost.
- If a backup finds no stored files while earlier backups list some, it stops with `files_unreachable` and changes nothing: the process can't see the files (check the `files` volume or `S3_BUCKET`).
- The backups live on the same server until you set up the off-server copy below. They hold all of a school's personal data. To take a copy by hand, run this and move the file off the server:

  ```sh
  umask 077
  docker compose exec -T backup tar -C /backups -c . > ~/school-os-backups.tar
  ```

### Backups off the server

Without this, losing the server loses the backups with it. school-os uses [restic](https://restic.net) to encrypt each school's newest backup and uploaded files on the server, every day, and send them to S3-compatible storage. The storage company can't read them.

1. **Open a storage account with a different company** than the one that runs the server, with its own login and two-step sign-in.
2. **Make a private bucket that keeps old versions** (versioning on), with a lifecycle rule that deletes old versions after 14 days, or your `BACKUP_KEEP_DAYS`. On Backblaze B2, versions are kept by default and the rule is `daysFromHidingToDeleting`.
3. **Make a key for that bucket alone that can list, read, write and delete by name, but not delete old versions** or change the bucket. On AWS that is a policy without `s3:DeleteObjectVersion`. On Backblaze B2 it is a key with `listBuckets`, `listFiles`, `readFiles` and `writeFiles` but not `deleteFiles`; make it with their API (`b2_create_key`), where you name each capability. With this key, someone who breaks into the server can hide the copies but not destroy them, and you have until the lifecycle rule runs to bring them back. `scripts/smoke.sh` tests this against a bucket set up this way; it has not been tried at each storage company, so check it once at yours.
4. Fill in `RESTIC_REPOSITORY`, `RESTIC_PASSWORD`, `BACKUP_ACCESS_KEY_ID` and `BACKUP_SECRET_ACCESS_KEY` in `.env`, then run `docker compose up -d`.
5. **Save `.env` in a password manager.** Without `RESTIC_PASSWORD` nobody can read the copies.
6. Wait for the first copy, then read the result. If it says another run is going, try again when that one is done. `copiedAt` has a time and `testedFrom` says `the off-server copy`.

   ```sh
   docker compose exec backup school-os backup-run --dir /backups --json
   ```

A copy is dropped after `BACKUP_KEEP_DAYS`, and the storage deletes it for good when the lifecycle rule runs. So a record deleted from a school can stay in the copies for about twice `BACKUP_KEEP_DAYS`.

### An alarm from outside

A server that is down can't email you. Set up two things that run somewhere else. Neither gets any school data.

- **A heartbeat monitor**, such as healthchecks.io: put its `https://` address in `BACKUP_PING_URL`. The backup service calls it every hour while everything is well. Set it to alert after 3 hours of silence.
- **An uptime monitor** on `https://<host name>/health` for each school, which answers `ok`.

### When a backup check fails

| Check | What to do |
| --- | --- |
| `backup of <school>` | Run `school-os doctor`. "Found no stored files" means the `files` volume or `S3_BUCKET` isn't visible to the backup service. |
| `copy off the server` | The email has restic's own words: usually the key, the password or the network. |
| `copy off the server`: the storage is empty | Something deleted the copies. Treat it as a [breach](privacy.md#breach-response-plan) until you know. With the storage account's own login, remove the delete markers from the bucket and replace the server's key. Then run `restic unlock --remove-all` and `restic check` as shown below. |
| `restore test`: cut off | The backup service was stopped, or ran out of memory on a large school. If it says so again the next day, raise `backup`'s `memory` limit in `compose.yaml`. |
| `restore test`: anything else | The newest backup doesn't come back whole. Raise `BACKUP_KEEP_DAYS` to keep the older ones until you know why. |
| `disk space` | Make the disk bigger, or run `docker image prune`. |
| `backup routine` | The control database didn't answer. Run `docker compose ps` and `docker compose logs db`. |

To run restic by hand, such as to list the copies:

```sh
docker compose run --rm --no-deps app sh -c 'AWS_ACCESS_KEY_ID=$BACKUP_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY=$BACKUP_SECRET_ACCESS_KEY restic --no-cache snapshots'
```

### Encryption

- **On the way:** HTTPS to browsers and to the storage.
- **Off the server:** restic encrypts the copies before they leave.
- **On the server:** PostgreSQL has no encryption of its own for stored data, and the backups kept there aren't encrypted either. Choose a host that encrypts its disks, or put Docker's data folder on an encrypted volume. That protects a stolen or discarded disk. It doesn't protect against someone who gets into the running server.

### If the server is lost

You need the copy of the backups, the copy of `.env`, and a new server with Docker. Anything written after the last copied backup is lost.

**With the off-server copy**, get school-os and put `.env` back as in step 1 below, then run this in place of steps 2 and 3:

```sh
docker compose run --rm app school-os restore-offsite --dir /backups --yes
```

It adds every school under its old host name and brings back its records and uploaded files. Then go on from step 4. `--school oak` brings back one school. `--snapshot <ID>` goes back to an earlier day's copy.

**With a copy you made by hand**, follow every step.

1. On the new server, get the same release of school-os (or a newer one) and put `.env` back. Build the image, but **don't start the server yet**:

   ```sh
   docker compose build
   ```

   No copy of `.env`? Make a new one as in [First install](#first-install). Everyone then signs in again, each webhook needs a new secret, and teachers reconnect Google Classroom.
2. Put the backups in the empty `backups` volume and list them:

   ```sh
   docker compose run --rm -T --no-deps app tar -C /backups -x < ~/school-os-backups.tar
   docker compose run --rm --no-deps app ls -l /backups
   ```

   From a plain folder instead of a `.tar` file, use `tar -C <folder> -c . | docker compose run --rm -T --no-deps app tar -C /backups -x`. Both leave the files owned by the app's user, which the next backup needs.
3. Create the control database, then add each school and restore its newest file. The file name starts with the school's ID. Use the ID the school had; `--name` is replaced by the restore.

   ```sh
   docker compose run --rm app school-os install
   docker compose run --rm app school-os add-school --id oak --hostname school.example.org --name "Oak School"
   docker compose run --rm app school-os restore --file /backups/oak-<newest>.json --yes
   ```

   Forgot a host name? Run the restore first: it changes nothing and prints the `add-school` command with the host name in it. If the restore says stored files were not in the backup, the copy's `files` folder is missing or incomplete.
4. When every school is restored, start the server and check it:

   ```sh
   docker compose up -d
   docker compose exec app school-os doctor
   ```

5. Point each host name's DNS at the new server. Sign in to each school and open an uploaded file.

**How long it takes:** in the first rehearsal (2026-12-23, two small generated schools, on a busy PC), steps 2 to 4 took 76 seconds with the image already built. Building the image comes on top, and took 13 minutes there. A school with years of records and files takes longer. `scripts/smoke.sh` prints the restore time on every run.

## Adding another school

Add its host name to `SCHOOL_HOSTNAMES`, with a comma **and a space** between names (`oak.example.org, elm.example.org`; without the space Caddy won't start, and every school goes offline), run `docker compose up -d` so Caddy picks it up, then run `add-school` and `add-principal` for it.

Webhooks never reach the host's own network unless `WEBHOOKS_ALLOW_PRIVATE=on`: then a principal may tick "This address is on the school's own network" for a system on it. Leave it off when the host runs more than one school, or anything a principal shouldn't reach. Link-local addresses (`169.254.0.0/16`, `fe80::/10`, where clouds serve instance metadata) are refused either way.

## Known gaps

- Setup only adds. To end an enrolment or remove a teacher from a class, there is no command yet.
- Backups are daily, not continuous: losing the server can lose up to a day of changes. They stay on the server until you set up [the off-server copy](#backups-off-the-server).
- One app container. It serves a school of a few hundred people; it isn't set up to run several copies behind a load balancer.
- The Arabic interface text is machine-drafted and needs a fluent review before families see it.
