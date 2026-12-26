#!/usr/bin/env bash
# Tries the new files of db/migrations on a copy of a database, and compares the
# result with a database that is built from the files alone. It only reads the
# database in DATABASE_URL. The copy is in memory, in a container without
# network, and it is gone at the end. See docs/database-changes.md.
#
#   trial.sh            copy the database in DATABASE_URL
#   trial.sh FILE       use this copy, made by pg_dump, instead
#
#   DOCKER_NETWORK      a network from which the database can be reached
#   SHOW_ERRORS         "yes": see run.sh
#
# On GitHub the page goes to the summary of the run. The outputs are "new" (yes or
# no) and "name", the first new file.
set -euo pipefail

file=${1:-}
image=postgres:15-alpine
repo=$(cd "$(dirname "$0")/../../.." && pwd)
box=finanzapp-trial-$$
work=$(mktemp -d)
trap 'docker rm -f "$box" > /dev/null 2>&1 || true; rm -rf "$work"' EXIT

# With the address of the database, so without anything but Postgres.
near() {
  docker run --rm --network "${DOCKER_NETWORK:-bridge}" -v "$repo:/repo:ro" \
    -e DATABASE_URL -e SHOW_ERRORS "$image" "$@"
}
inside() { docker exec -i "$box" "$@"; }
run() {
  docker exec -e DATABASE_URL="postgres:///$1?user=postgres" -e SHOW_ERRORS "$box" \
    bash /repo/scripts/db/change/run.sh
}
# The structure of a database, one line for each part of it: what the page may
# show, a tab, and the rest.
structure() {
  inside psql -X -q -A -t -U postgres -d "$1" -f /repo/scripts/db/change/structure.sql \
    -c "SELECT concat_ws(' ', kind, name, nullif(shown, '')) || E'\t' || translate(detail, E'\n\t', '  ')
          FROM change_structure" | LC_ALL=C sort
}
only_in() {
  local fields=1
  if [ "${SHOW_ERRORS:-}" = yes ]; then fields=1-; fi
  cut -f "$fields" | sed "s/^/  only in $1 /"
}
say() { printf '%s\n' "$@" >> "$work/page"; }
output() { if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "$1" >> "$GITHUB_OUTPUT"; fi; }
# Prints the page and ends: 0 when all is well.
finish() {
  cat "$work/page"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then cat "$work/page" >> "$GITHUB_STEP_SUMMARY"; fi
  exit "$1"
}
refuse() {
  say '### The database change was stopped' '' '```' "$@" '```' '' \
    'Production is as before, and the version that is live stays live.'
  finish 1
}

if [ -z "$file" ]; then
  new=$(near bash /repo/scripts/db/change/run.sh new) || refuse "$new"
  if [ -z "$new" ]; then
    output new=no
    say 'This version has no database change.'
    finish 0
  fi
fi

docker run -d --rm --name "$box" --network none --tmpfs /var/lib/postgresql/data \
  -v "$repo:/repo:ro" -e POSTGRES_HOST_AUTH_METHOD=trust "$image" > /dev/null
# The image starts Postgres twice. Only the second one listens on TCP.
inside sh -c 'until pg_isready -q -h 127.0.0.1; do sleep 0.2; done'
for database in copy files copy_again files_again; do
  inside createdb -U postgres -T template0 "$database"
done

copy() {
  if [ -n "$file" ]; then cat "$file"; else
    # shellcheck disable=SC2016
    near sh -c 'pg_dump -Fc --no-owner --no-privileges "$DATABASE_URL"'
  fi
}
if ! { copy | inside pg_restore -U postgres -d copy --no-owner --no-privileges --exit-on-error; } 2> "$work/said"; then
  if [ "${SHOW_ERRORS:-}" = yes ]; then cat "$work/said" >&2; fi
  refuse 'STOP: production could not be copied'
fi

change=$(run copy) || refuse "$change"
alone=$(run files) || refuse 'STOP: the files alone do not build a database' "$alone"

# Postgres writes some rules in another way after a restore, so both take one.
for database in copy files; do
  inside sh -c "pg_dump -U postgres -s $database | psql -X -q -v ON_ERROR_STOP=1 -U postgres ${database}_again" > /dev/null
done
structure copy_again > "$work/copy"
structure files_again > "$work/files"
if ! cmp -s "$work/copy" "$work/files"; then
  refuse "$change" '' 'STOP: production would not have the structure of the files' \
    "$(comm -23 "$work/copy" "$work/files" | only_in 'production:')" \
    "$(comm -13 "$work/copy" "$work/files" | only_in 'the files: ')"
fi

names=$(grep -E '^[0-9]{8}_' <<< "$change" || true)
output new=yes
output "name=$(head -n 1 <<< "${names%.sql}")"
say '### This version changes the database' '' \
  'It was tried on a copy of production. Production itself is still as before.' '' \
  '```' "$change" '' '  Structure      the same as the files' '```' '' \
  '- **Yes:** a restore point, then the change, and then the new version goes live.' \
  '- **No:** nothing changes, and the version of now stays live.' ''
for name in $names; do
  say "$name" '' '````sql' "$(cat "$repo/db/migrations/$name")" '````' ''
done
finish 0
