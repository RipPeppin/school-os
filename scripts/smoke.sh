#!/usr/bin/env bash
# End-to-end check of the Docker install (docs/deploy.md): builds and starts compose.yaml on spare
# ports, adds a school and its Principal, signs in by email link, and calls the API as them. Then the
# bad days: a second school, a restore, a damaged backup, a lost server, a good and a failed upgrade.
# Usage: scripts/smoke.sh [--keep]   (--keep leaves the stack running for a look in the browser)
# Another install on this machine uses school-os:latest? Set SCHOOL_OS_IMAGE, or this rebuilds its tag.
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=${SMOKE_PROJECT:-school-os-smoke}
export SMOKE_PORT=${SMOKE_PORT:-18443} SMOKE_MAIL_PORT=${SMOKE_MAIL_PORT:-18025}
export SMOKE_OFFSITE=$COMPOSE_PROJECT_NAME-offsite
compose=(docker compose --env-file "${SMOKE_ENV:-.env.smoke}" -f compose.yaml -f compose.smoke.yaml)
base="https://localhost:$SMOKE_PORT"
jar=$(mktemp)
pass=0

if [[ ! -f ${SMOKE_ENV:-.env.smoke} ]]; then
  printf 'POSTGRES_PASSWORD=smoke-%s\nBETTER_AUTH_SECRET=%s\nSCHOOL_HOSTNAMES=localhost\nSMTP_URL=smtp://mailpit:1025\n' \
    "$RANDOM$RANDOM" "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" > .env.smoke
fi
# The app and backup services read the same settings instead of .env.
export SCHOOL_OS_ENV_FILE=${SMOKE_ENV:-.env.smoke}

cleanup() {
  rm -f "$jar" "${elm_jar:-}" .smoke-backups.tar
  [[ ${1:-} == keep ]] || rm -rf .smoke-upgrade
  if [[ ${1:-} != keep ]]; then
    "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
    docker rm -fv "$SMOKE_OFFSITE" >/dev/null 2>&1 || true
    docker network rm "$SMOKE_OFFSITE" >/dev/null 2>&1 || true
  fi
}
trap 'cleanup' EXIT
[[ ${1:-} == --keep ]] && trap 'cleanup keep' EXIT

latest_link() {
  local body
  body=$(curl -s "http://localhost:$SMOKE_MAIL_PORT/api/v1/message/latest")
  grep -oE 'https://(elm\.)?localhost/auth/magic-link/verify[^"\\ ]*' <<<"$body" | head -1 || true
}
ok() { pass=$((pass + 1)); echo "ok $pass - $1"; }
fail() { echo "not ok - $1" >&2; "${compose[@]}" logs --tail 50 app >&2 || true; exit 1; }
req() { curl -sk -b "$jar" -c "$jar" "$@"; }

# sign_in <origin> <email> <cookie jar>: asks for an email link and opens it. Sign-in is rate limited.
# `link` is the last link used, so an older email is never taken for the new one.
sign_in() {
  local code new="" host=${1%:*}
  for _ in $(seq 1 15); do
    code=$(curl -sk -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' \
      -d "{\"email\":\"$2\",\"callbackURL\":\"/\"}" "$1/auth/sign-in/magic-link")
    [[ $code == 429 ]] || break
    sleep 2
  done
  [[ $code == 200 ]] || fail "the sign-in link for $2 is sent (got $code)"
  for _ in $(seq 1 20); do
    new=$(latest_link)
    [[ -n $new && $new != "$link" ]] && break
    sleep 1
  done
  [[ -n $new && $new != "$link" ]] || fail "the sign-in email for $2 arrives"
  link=$new
  curl -sk -b "$3" -c "$3" -o /dev/null "${link/$host/$1}"
}

# The storage company the backups are copied to: outside the stack, so it outlives the lost server.
docker rm -fv "$SMOKE_OFFSITE" >/dev/null 2>&1 || true
docker network inspect "$SMOKE_OFFSITE" >/dev/null 2>&1 || docker network create "$SMOKE_OFFSITE" >/dev/null
MSYS_NO_PATHCONV=1 docker run -d --name "$SMOKE_OFFSITE" --network "$SMOKE_OFFSITE" --network-alias storage \
  --tmpfs /data --tmpfs /versions --tmpfs /iam \
  versity/versitygw:v1.12.0@sha256:6c597c8e9f7aa4ea25ebc1c414349949d1b385a08eac84705e1ec2a876bb8158 \
  --access owner --secret owner-secret --iam-dir /iam posix --versioning-dir /versions /data >/dev/null \
  || fail "start the off-server storage"

# SMOKE_PREBUILT=1 tests the school-os:latest image already built (CI builds it with the layer cache).
build=--build
[[ -n ${SMOKE_PREBUILT:-} ]] && build=--no-build
"${compose[@]}" up -d "$build" --wait --wait-timeout 300 || fail "stack starts"
ok "stack starts and the app is healthy"

# compose.yaml's limits reach every container: read-only root, capabilities dropped, no privilege
# gain, rotated logs, memory, CPU and process limits, and a stop grace period.
for svc in db app caddy backup; do
  conf=$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}} {{json .HostConfig.CapDrop}} {{json .HostConfig.SecurityOpt}} {{index .HostConfig.LogConfig.Config "max-size"}} {{.HostConfig.Memory}} {{json .HostConfig.PidsLimit}} {{.HostConfig.NanoCpus}} {{json .Config.StopTimeout}}' \
    "$("${compose[@]}" ps -q "$svc")") || fail "inspect $svc"
  read -r ro caps sec logsize mem pids cpus grace <<<"$conf"
  [[ $ro == true && $caps == *ALL* && $sec == *no-new-privileges* && -n $logsize && $mem -gt 0 \
    && $pids =~ ^[1-9] && $cpus -gt 0 && $grace =~ ^[1-9] ]] || fail "$svc is hardened (got: $conf)"
done
[[ $("${compose[@]}" exec -T app id -u) != 0 ]] || fail "the app runs as root"
! "${compose[@]}" exec -T app sh -c 'touch /app/x' 2>/dev/null || fail "the app's root filesystem is writable"
leftovers=$(MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T app find /app -path /app/node_modules -prune -o \
  \( -name '*.test.ts' -o -name '*.test.tsx' -o -name dev.env -o -name seed.ts -o -name seed-new-school.ts -o -name testing.ts \
  -o -name test-databases.ts -o -name postgres-setup.ts \) -print) || fail "list the image's files"
[[ -z $leftovers ]] || fail "test or development files in the image: $leftovers"
ok "every service is locked down, and the image runs as a user with no test or dev files"

"${compose[@]}" exec -T app school-os add-school --id smoke --hostname localhost --name "Smoke School" --json >/dev/null \
  || fail "add-school"
"${compose[@]}" exec -T app school-os add-principal --school smoke --email head@smoke.test \
  --given-name Sara --family-name Haddad --json >/dev/null || fail "add-principal"
"${compose[@]}" exec -T app school-os doctor --json >/dev/null || fail "doctor"
ok "admin CLI adds a school and its Principal, doctor passes"

[[ $(req "$base/health") == ok ]] || fail "health over HTTPS"
ok "health answers through Caddy over HTTPS"

[[ $(req "$base/sign-in-methods") == '{"google":false}' ]] || fail "sign-in methods without Google"
ok "without a Google client, sign-in offers only the email link"

# Bodies go into variables first: under pipefail, grep -q closing a pipe early fails curl (23).
html=$(req "$base/")
[[ $html == *'id="root"'* ]] || fail "web app at /"
[[ $(req "$base/classes/some-deep-link") == *'id="root"'* ]] || fail "deep link serves the app"
asset=$(grep -m1 -o '/assets/[^"]*\.js' <<<"$html")
headers=$(req -I "$base$asset")
grep -qi 'cache-control: public, max-age=31536000, immutable' <<<"$headers" || fail "asset caching"
headers=$(req -I "$base/")
grep -qi 'x-content-type-options: nosniff' <<<"$headers" || fail "security headers"
ok "web app, deep links, asset caching and security headers"

# Strings only the fake school has (packages/fake-data); scripts/smoke-markers.test.ts keeps them true.
fake_markers=(school-cedar-hill Abdullah-Rahman)
for js in $(grep -o '/assets/[^"]*\.js' <<<"$html"); do
  body=$(req "$base$js")
  for marker in "${fake_markers[@]}"; do
    [[ $body != *"$marker"* ]] || fail "fake data ($marker) in the production bundle: $js"
  done
done
ok "the production bundle carries no fake data"

code=$(req -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' "$base/rpc/core/me")
[[ $code == 401 ]] || fail "signed-out API call is refused (got $code)"
code=$(req -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' \
  -d '{"personId":"x"}' "$base/auth/dev/sign-in")
[[ $code == 404 ]] || fail "development picker is off in production (got $code)"
ok "signed-out calls are refused and the development picker is off"

code=$(req -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' \
  -d '{"email":"head@smoke.test","callbackURL":"/"}' "$base/auth/sign-in/magic-link")
[[ $code == 200 ]] || fail "email sign-in link is sent (got $code)"
link=""
for _ in $(seq 1 20); do
  link=$(latest_link)
  [[ -n $link ]] && break
  sleep 1
done
[[ -n $link ]] || fail "sign-in email arrives"
ok "the sign-in email arrives with a link"

req -o /dev/null "${link/https:\/\/localhost/$base}" || fail "open sign-in link"
me=$(req -X POST -H 'content-type: application/json' -d '{}' "$base/rpc/core/me")
echo "$me" | grep -q 'Haddad' || fail "signed in as the Principal (got: $me)"
ok "the link signs the Principal in and the API answers as them"

csv='student_given_name,student_family_name,grade_level,guardian_given_name,guardian_family_name,guardian_email,guardian_phone\nYusuf,Najjar,3,Huda,Najjar,huda@smoke.test,8135550142'
report=$(req -X POST -H 'content-type: application/json' \
  -d "{\"csv\":\"$csv\",\"decisions\":{}}" "$base/api/imports")
[[ $report == *'"studentsAdded":1'* && $report == *'"guardiansAdded":1'* ]] \
  || fail "the Principal imports a family (got: $report)"
ok "the Principal imports a student and guardian from a CSV"

sent=$(req -X POST -H 'content-type: application/json' \
  -d '{"json":{"page":"/import?x=1","note":"Smoke note"}}' "$base/rpc/feedback/send")
[[ $sent == *'feedback-'* ]] || fail "the feedback button saves a note (got: $sent)"
"${compose[@]}" exec -T app school-os feedback --school smoke --json | grep -q '"page":"/import"' \
  || fail "the host lists the note, without its query string"
ok "a feedback note is saved and the host can list it"

# The body is the file itself. A relative path: Windows curl can't open /tmp paths here.
printf 'smoke file' > .smoke-upload.txt
upload=$(req -H 'content-type: text/plain' --data-binary @.smoke-upload.txt "$base/files" || true)
key=$(echo "$upload" | grep -o '"key":"[^"]*"' | cut -d'"' -f4 || true)
rm -f .smoke-upload.txt
[[ -n $key ]] || fail "the Principal uploads a file (got: $upload)"
# Through the backup service, as the daily run does: it must see the files volume too.
MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T backup school-os backup --school smoke --dir /backups --json >/dev/null \
  || fail "backup with a stored file"
MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T app cat "/backups/files/smoke/$key" | grep -q 'smoke file' \
  || fail "the backup holds a copy of the uploaded file"
ok "an uploaded file is copied into the backup"

setup='{"timeZone":"America/New_York","gradingPeriods":[{"id":"q1","name":"Quarter 1","startsOn":"2026-09-01","endsOn":"2027-06-15"}],"staff":[{"givenName":"Rana","familyName":"Saleh","email":"rana@smoke.test","roles":["teacher"]}],"sections":[{"id":"math-3a","courseName":"Math 3","subject":"math","gradeLevel":3,"room":"12","startsAt":"08:30","endsAt":"09:15","days":[1,2,3,4,5],"teachers":["rana@smoke.test"],"categories":[{"name":"Homework","weight":40},{"name":"Tests","weight":60}],"students":[{"givenName":"Yusuf","familyName":"Najjar","gradeLevel":3}]}]}'
MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T app sh -c 'cat > /tmp/setup.json' <<<"$setup" || fail "copy the setup file"
MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T app school-os setup --school smoke --file /tmp/setup.json --json \
  | grep -q '"studentsEnrolled":1' || fail "setup adds a teacher and a class and enrols the student"
# A fresh browser: the Principal's cookie would need an Origin header.
teacher_jar=$(mktemp)
sign_in "$base" rana@smoke.test "$teacher_jar"
sections=$(curl -sk -b "$teacher_jar" -X POST -H 'content-type: application/json' -d '{"json":{}}' "$base/rpc/core/sections")
roster=$(curl -sk -b "$teacher_jar" -X POST -H 'content-type: application/json' \
  -d '{"json":{"sectionId":"math-3a"}}' "$base/rpc/core/roster")
work=$(curl -sk -b "$teacher_jar" -X POST -H 'content-type: application/json' \
  -d '{"json":{"sectionId":"math-3a"}}' "$base/rpc/assignments/list")
rm -f "$teacher_jar"
[[ $sections == *'math-3a'* && $roster == *'Yusuf'* ]] \
  || fail "the teacher signs in and sees the class and its student (got: $sections / $roster)"
[[ $work == *'"weight":0.4'* ]] || fail "the teacher opens the class's assignments (got: $work)"
ok "setup adds a teacher and a class; the teacher signs in, sees the student and opens assignments"

req -o /dev/null -X POST -H 'content-type: application/json' \
  -d '{"email":"stranger@smoke.test","callbackURL":"/"}' "$base/auth/sign-in/magic-link"
sleep 2
stranger=$(latest_link)
if [[ -n $stranger && $stranger != "$link" ]]; then
  other=$(mktemp)
  curl -sk -b "$other" -c "$other" -o /dev/null "${stranger/https:\/\/localhost/$base}"
  code=$(curl -sk -b "$other" -o /dev/null -w '%{http_code}' -X POST \
    -H 'content-type: application/json' -d '{}' "$base/rpc/core/me")
  rm -f "$other"
  [[ $code == 401 ]] || fail "an unknown email's link must not sign in (got $code)"
fi
ok "an email that belongs to nobody at the school can't sign in"

"${compose[@]}" restart app >/dev/null
for _ in $(seq 1 60); do [[ $(req "$base/health" || true) == ok ]] && break; sleep 2; done
logs=$("${compose[@]}" logs app)
[[ $logs == *'Every school is up to date'* ]] || fail "a restart with nothing to migrate skips the backup"
ok "a restart with nothing to migrate skips the backup and serves again"

# --- Bad days (issue 874). The commands are the ones docs/deploy.md gives. ---
export COMPOSE_PROGRESS=quiet
elm="https://elm.localhost:$SMOKE_PORT"
elm_jar=$(mktemp)
admin() { MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T app school-os "$@"; }
# The same, in a container of its own, while the server is stopped.
once() { MSYS_NO_PATHCONV=1 "${compose[@]}" run --rm -T app school-os "$@" </dev/null; }
me() { curl -sk -b "$2" -X POST -H 'content-type: application/json' -d '{}' "$1/rpc/core/me"; }
# Every row a school has, one per line, except the log of host commands, which each command adds to,
# and the week the memo starts from, which a restore clears on purpose (docs/admin-cli.md).
rows() {
  "${compose[@]}" exec -T db pg_dump -U postgres --data-only --inserts -n public "school_os_$1" 2>/dev/null |
    grep -v -e '^.\(un\)\?restrict ' -e "'host.accessed'" |
    sed -E '/^INSERT INTO public\.school VALUES/s/"(from|since)": "[^"]*", //g' | LC_ALL=C sort ||
    fail "read $1's rows"
}
same() {
  [[ $2 == *INSERT* ]] || fail "$1: no rows to compare"
  [[ $2 == "$3" ]] || { diff <(echo "$2") <(echo "$3") | head -20 >&2 || true; fail "$1"; }
}
# upload <origin> <jar> <text>: a Staff Hub file its uploader may open. Prints its key.
upload() {
  curl -sk -b "$2" -H 'content-type: text/plain' -H 'x-staff-hub: 1' --data-raw "$3" "$1/files" |
    grep -o '"key":"[^"]*"' | cut -d'"' -f4
}
opens() { [[ $(curl -sk -b "$2" "$1/files/$3") == "$4" ]]; }
families=0
add_family() {
  families=$((families + 1))
  curl -sk -b "$2" -X POST -H 'content-type: application/json' "$1/api/imports" -d "{\"decisions\":{},\"csv\":\"$(
    )student_given_name,student_family_name,grade_level,guardian_given_name,guardian_family_name,guardian_email,guardian_phone\\n$(
    )$3,Aziz,4,Mona$3,Aziz,$3@smoke.test,81355501$((43 + families))\"}" | grep -q '"studentsAdded":1' || fail "import $3"
}
backup_file() { grep -o "/backups/$1-[^\"]*\.json" <<<"$2" | head -1; }

export SCHOOL_HOSTNAMES="localhost, elm.localhost"
"${compose[@]}" up -d --no-build --wait --wait-timeout 120 || fail "a second host name"
admin add-school --id elm --hostname elm.localhost --name "Elm School" --json >/dev/null || fail "add elm"
admin add-principal --school elm --email head@elm.test --given-name Layla --family-name Nasser --json >/dev/null \
  || fail "add elm's Principal"
sign_in "$elm" head@elm.test "$elm_jar"
[[ $(me "$elm" "$elm_jar") == *Nasser* && $(me "$base" "$jar") == *Haddad* ]] || fail "both Principals are signed in"
[[ $(me "$elm" "$jar") != *Haddad* ]] || fail "one school's session opens the other"
smoke_key=$(upload "$base" "$jar" "smoke's file") || fail "upload to smoke"
elm_key=$(upload "$elm" "$elm_jar" "elm's file") || fail "upload to elm"
opens "$base" "$jar" "$smoke_key" "smoke's file" && opens "$elm" "$elm_jar" "$elm_key" "elm's file" \
  || fail "each school opens its own file"
ok "a second school runs beside the first"

out=$(admin backup --dir /backups --json) || fail "back up both schools"
smoke_rows=$(rows smoke)
add_family "$base" "$jar" Late
add_family "$elm" "$elm_jar" Kept
MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T app rm "/data/files/smoke/$smoke_key"
[[ $(rows smoke) == *Late* ]] || fail "smoke changed after its backup"
elm_rows=$(rows elm)
"${compose[@]}" stop app >/dev/null
once restore --file "$(backup_file smoke "$out")" --yes --json >/dev/null || fail "restore smoke"
same "a restore brings back the school's rows" "$smoke_rows" "$(rows smoke)"
same "a restore leaves the other school alone" "$elm_rows" "$(rows elm)"
"${compose[@]}" up -d --no-build --wait --wait-timeout 120 || fail "start after a restore"
opens "$base" "$jar" "$smoke_key" "smoke's file" || fail "a restore brings back a lost file"
opens "$elm" "$elm_jar" "$elm_key" "elm's file" || fail "elm's file still opens"
ok "restoring one school brings back its rows and file, and leaves the other alone"

good=$(backup_file smoke "$out")
MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T app sh -c \
  "head -c -200 $good > /tmp/cut.json; sed s/Haddad/Hadded/ $good > /tmp/edited.json; ! cmp -s $good /tmp/edited.json" \
  || fail "make damaged backups"
smoke_rows=$(rows smoke)
for bad in cut edited; do
  ! refused=$(admin restore --file "/tmp/$bad.json" --yes --json 2>&1) || fail "a $bad backup is restored"
  [[ $refused == *'"bad_backup"'* ]] || fail "a $bad backup is refused as damaged (got: $refused)"
done
same "a refused backup changes nothing" "$smoke_rows" "$(rows smoke)"
ok "a cut short or edited backup is refused, and the school keeps its data"

# Copies off the server (issue 879), in storage set up as docs/deploy.md says.
storage() {
  MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T -w /app/apps/server app node --input-type=module - "$1" < scripts/smoke-storage.mjs
}
routine() { MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T backup school-os "$@" --dir /backups --json; }
docker exec "$SMOKE_OFFSITE" versitygw admin --access owner --secret owner-secret --endpoint-url http://127.0.0.1:7070 \
  create-user --access server --secret server-secret --role user >/dev/null || fail "make the server's storage key"
storage setup || fail "make the bucket"
# restic must not need the small /tmp: a slow upload would overflow it.
"${compose[@]}" exec -T backup sh -c 'head -c 70m /dev/zero > /tmp/full' 2>/dev/null || true
report=$(routine backup-run) || fail "copy the backups off the server (got: $report)"
"${compose[@]}" exec -T backup rm /tmp/full || fail "/tmp was full during the copy"
[[ $report == *'"testedFrom":"the off-server copy"'* ]] || fail "a restore is tested from the off-server copy (got: $report)"
routine backup-status >/dev/null || fail "backup-status after a good run"
[[ -z $("${compose[@]}" exec -T db psql -U postgres -Atc "select datname from pg_database where datname like 'scratch%'") ]] \
  || fail "the restore test left its scratch database"
! docker exec "$SMOKE_OFFSITE" grep -rlE 'Haddad|smoke.s file' /data /versions || fail "the off-server copy is readable without the password"
ok "backups are copied off the server, unreadable there, and a restore from the copy is tested"

storage wipe || fail "the server's key can't delete the copies for good"
storage undelete || fail "the owner undoes the deletion"
MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T backup sh -c 'AWS_ACCESS_KEY_ID=$BACKUP_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY=$BACKUP_SECRET_ACCESS_KEY
  export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; restic --no-cache unlock --remove-all && restic --no-cache check' >/dev/null 2>&1 \
  || fail "the copies are whole again"
ok "someone with the server's key can't destroy the copies"

# The server is lost: every volume goes, and only the copy of the backup folder is left.
out=$(admin backup --dir /backups --json) || fail "the last backup"
smoke_rows=$(rows smoke) elm_rows=$(rows elm)
MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T backup tar -C /backups -c . > .smoke-backups.tar || fail "copy the backups off the server"
"${compose[@]}" down -v >/dev/null 2>&1 || fail "lose the server"
[[ -z $(docker volume ls -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME") ]] || fail "a volume is left"
started=$SECONDS
MSYS_NO_PATHCONV=1 "${compose[@]}" run --rm -T --no-deps app tar -C /backups -x < .smoke-backups.tar || fail "copy the backups in"
once install --json >/dev/null || fail "install on the empty server"
for school in smoke:localhost elm:elm.localhost; do
  id=${school%%:*}
  once add-school --id "$id" --hostname "${school#*:}" --name "$id" --json >/dev/null || fail "register $id again"
  once restore --file "$(backup_file "$id" "$out")" --yes --json | grep -q '"missingFiles":\[\]' || fail "bring $id back"
done
same "a lost server's first school comes back" "$smoke_rows" "$(rows smoke)"
same "a lost server's second school comes back" "$elm_rows" "$(rows elm)"
"${compose[@]}" up -d --no-build --wait --wait-timeout 120 || fail "start the new server"
admin doctor --json >/dev/null || fail "doctor on the new server"
took=$((SECONDS - started))
link=""
: > "$jar"; : > "$elm_jar"
sign_in "$base" head@smoke.test "$jar"
sign_in "$elm" head@elm.test "$elm_jar"
[[ $(me "$base" "$jar") == *Haddad* && $(me "$elm" "$elm_jar") == *Nasser* ]] || fail "people sign in on the new server"
opens "$base" "$jar" "$smoke_key" "smoke's file" && opens "$elm" "$elm_jar" "$elm_key" "elm's file" \
  || fail "uploaded files open on the new server"
ok "a lost server comes back from its backup folder alone, in ${took}s"

# Lost again, and this time nothing was kept but .env: one command brings everything back.
add_family "$elm" "$elm_jar" Newest
"${compose[@]}" exec -T backup school-os backup --dir /backups --json >/dev/null || fail "a last backup"
for attempt in {1..60}; do
  if report=$(routine backup-run 2>&1); then break; fi
  [[ $report == *'"reason":"busy"'* && $attempt -lt 60 ]] \
    || fail "copy the last backup off the server (got: $report)"
  sleep 1
done
smoke_rows=$(rows smoke) elm_rows=$(rows elm)
"${compose[@]}" down -v >/dev/null 2>&1 || fail "lose the server again"
started=$SECONDS
once restore-offsite --dir /backups --yes --json >/dev/null || fail "restore from the off-server copy"
same "the first school comes back from the off-server copy" "$smoke_rows" "$(rows smoke)"
same "the second school comes back from the off-server copy" "$elm_rows" "$(rows elm)"
"${compose[@]}" up -d --no-build --wait --wait-timeout 180 || fail "start the server from the off-server copy"
opens "$base" "$jar" "$smoke_key" "smoke's file" && opens "$elm" "$elm_jar" "$elm_key" "elm's file" \
  || fail "sessions and files work after restore-offsite"
ok "a lost server comes back from the off-server copy with one command, in $((SECONDS - started))s"

# The next release, as this image with one more migration, then one that fails halfway.
mkdir -p .smoke-upgrade
migration() { # <folder> <from folder> <tag> <sql>
  rm -rf ".smoke-upgrade/$1" && cp -r "$2" ".smoke-upgrade/$1"
  printf '%s\n' "$4" > ".smoke-upgrade/$1/$3.sql"
  "${compose[@]}" exec -T app node -e 'const j = JSON.parse(require("fs").readFileSync(0, "utf8")), l = j.entries.at(-1);
    j.entries.push({ ...l, idx: l.idx + 1, when: l.when + 1, tag: process.argv[1] }); console.log(JSON.stringify(j))' "$3" \
    < "$2/meta/_journal.json" > ".smoke-upgrade/$1/meta/_journal.json"
  printf 'services:\n  app:\n    volumes:\n      - ./.smoke-upgrade/%s:/app/apps/server/drizzle/school:ro\n' "$1" > ".smoke-upgrade/$1.yaml"
}
migration next apps/server/drizzle/school 9998_smoke "alter table person add column smoke_note text not null default 'kept';"
migration broken .smoke-upgrade/next 9999_smoke "update person set given_name = 'Broken';
--> statement-breakpoint
select 1/0;"
"${compose[@]}" -f .smoke-upgrade/next.yaml up -d --no-build --wait --wait-timeout 120 || fail "upgrade to a new migration"
for id in smoke elm; do
  [[ $("${compose[@]}" exec -T db psql -U postgres -Atc "select count(*) > 0 and bool_and(smoke_note = 'kept') from person" "school_os_$id") == t ]] \
    || fail "the migration reached $id"
done
[[ $(me "$base" "$jar") == *Haddad* ]] || fail "the upgraded server answers"
ok "an upgrade with a new migration keeps both schools' data"

smoke_rows=$(rows smoke) elm_rows=$(rows elm)
"${compose[@]}" -f .smoke-upgrade/broken.yaml up -d --no-build app >/dev/null 2>&1 || fail "start the broken release"
logs=""
for _ in $(seq 1 60); do
  logs=$("${compose[@]}" logs app 2>&1)
  [[ $logs == *'Upgrade failed and the 1 school(s) it reached were restored'* ]] && break
  sleep 1
done
[[ $logs == *'Upgrade failed and the 1 school(s) it reached were restored'* ]] || fail "a failed migration is rolled back"
"${compose[@]}" stop app >/dev/null
same "a failed migration leaves the first school as it was" "$smoke_rows" "$(rows smoke)"
same "a failed migration leaves the second school as it was" "$elm_rows" "$(rows elm)"
"${compose[@]}" -f .smoke-upgrade/next.yaml up -d --no-build --wait --wait-timeout 120 || fail "go back to the release before"
[[ $(me "$base" "$jar") == *Haddad* && $(me "$elm" "$elm_jar") == *Nasser* ]] || fail "both schools answer again"
ok "a failed migration puts the schools back, and the release before it serves them again"

echo "all $pass checks passed"
