#!/usr/bin/env bash
# End-to-end check of the Docker install (docs/deploy.md): builds and starts compose.yaml on spare
# ports, adds a school and its Principal, signs in by email link, and calls the API as them.
# Usage: scripts/smoke.sh [--keep]   (--keep leaves the stack running for a look in the browser)
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=school-os-smoke
export SMOKE_PORT=${SMOKE_PORT:-18443} SMOKE_MAIL_PORT=${SMOKE_MAIL_PORT:-18025}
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
  rm -f "$jar"
  if [[ ${1:-} != keep ]]; then "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; fi
}
trap 'cleanup' EXIT
[[ ${1:-} == --keep ]] && trap 'cleanup keep' EXIT

latest_link() {
  local body
  body=$(curl -s "http://localhost:$SMOKE_MAIL_PORT/api/v1/message/latest")
  grep -o 'https://localhost/auth/magic-link/verify[^"\\ ]*' <<<"$body" | head -1 || true
}
ok() { pass=$((pass + 1)); echo "ok $pass - $1"; }
fail() { echo "not ok - $1" >&2; "${compose[@]}" logs --tail 50 app >&2 || true; exit 1; }
req() { curl -sk -b "$jar" -c "$jar" "$@"; }

"${compose[@]}" up -d --build --wait --wait-timeout 300 || fail "stack starts"
ok "stack starts and the app is healthy"

"${compose[@]}" exec -T app school-os add-school --id smoke --hostname localhost --name "Smoke School" --json >/dev/null \
  || fail "add-school"
"${compose[@]}" exec -T app school-os add-principal --school smoke --email head@smoke.test \
  --given-name Sara --family-name Haddad --json >/dev/null || fail "add-principal"
"${compose[@]}" exec -T app school-os doctor --json >/dev/null || fail "doctor"
ok "admin CLI adds a school and its Principal, doctor passes"

[[ $(req "$base/health") == ok ]] || fail "health over HTTPS"
ok "health answers through Caddy over HTTPS"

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

for js in $(grep -o '/assets/[^"]*\.js' <<<"$html"); do
  body=$(req "$base$js")
  [[ $body != *faker* ]] || fail "fake data in the production bundle: $js"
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

# A relative path: Windows curl can't open /tmp paths inside -F.
printf 'smoke file' > .smoke-upload.txt
upload=$(req -F "file=@.smoke-upload.txt;type=text/plain;filename=note.txt" "$base/files" || true)
key=$(echo "$upload" | grep -o '"key":"[^"]*"' | cut -d'"' -f4 || true)
rm -f .smoke-upload.txt
[[ -n $key ]] || fail "the Principal uploads a file (got: $upload)"
# Through the backup service, as the daily run does: it must see the files volume too.
MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T backup school-os backup --school smoke --dir /backups --json >/dev/null \
  || fail "backup with a stored file"
MSYS_NO_PATHCONV=1 "${compose[@]}" exec -T app cat "/backups/files/smoke/$key" | grep -q 'smoke file' \
  || fail "the backup holds a copy of the uploaded file"
ok "an uploaded file is copied into the backup"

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
"${compose[@]}" logs app | grep -q 'Every school is up to date' || fail "a restart with nothing to migrate skips the backup"
ok "a restart with nothing to migrate skips the backup and serves again"

echo "all $pass checks passed"
