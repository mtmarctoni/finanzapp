#!/usr/bin/env bash
# Makes a restore point in Neon: a branch that holds everything as it is now.
# Neon removes it after almost 30 days. When this fails, the change must not run.
#
#   restore-point.sh NAME
#
#   DATABASE_URL      the database that is about to change
#   NEON_API_KEY      a key for the project of that database
#   NEON_PROJECT_ID   the project
#   NEON_API, PAUSE   another address and shorter pauses, for the tests
#
# An answer of Neon can hold an address, so only its status and code are printed.
set -euo pipefail

name=before-$1-$(date -u +%Y-%m-%d-%H%M)
project=${NEON_API:-https://console.neon.tech/api/v2}/projects/$NEON_PROJECT_ID
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Puts the answer into a file and prints the status, or 000 without an answer.
call() {
  curl -s -m 30 -o "$work/answer" -w '%{http_code}' -X "$1" "$project/$2" \
    -H "Authorization: Bearer $NEON_API_KEY" -H 'Content-Type: application/json' \
    ${3:+--data "$3"} || true
}
answer() { jq -er "$1" "$work/answer" 2> /dev/null; }
refuse() {
  local code
  code=$(answer '.code | select(test("^[A-Z_]+$"))') || code='no code'
  echo "STOP: no restore point, because $1 (status $status, $code)"
  exit 1
}

# The branch to copy is the one behind the address, not the first of the project.
endpoint=$(sed -E 's#^.*@([a-z0-9-]+)\..*$#\1#' <<< "$DATABASE_URL")
status=$(call GET "endpoints/$endpoint")
[ "$status" = 200 ] || refuse 'the project does not have this database'
parent=$(answer .endpoint.branch_id) || refuse 'the answer names no branch'

# A little less than 30 days, the most that Neon accepts.
body=$(jq -n --arg name "$name" --arg parent "$parent" \
  '{branch: {name: $name, parent_id: $parent, expires_at: (now + 30 * 86400 - 3600 | todate)}}')
for _ in $(seq 1 20); do
  status=$(call POST branches "$body")
  [ "$status" = 423 ] || break # 423: something else is going on in the project
  sleep "${PAUSE:-3}"
done
[ "$status" = 201 ] || refuse 'Neon did not make it'
branch=$(answer .branch.id) || refuse 'the answer names no restore point'

for _ in $(seq 1 20); do
  status=$(call GET "branches/$branch")
  if [ "$status" = 200 ] && [ "$(answer .branch.current_state)" = ready ]; then
    echo "restore point $name"
    exit
  fi
  sleep "${PAUSE:-3}"
done
refuse 'it did not become ready'
