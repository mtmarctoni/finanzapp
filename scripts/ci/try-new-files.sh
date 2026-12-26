#!/usr/bin/env bash
# Tries the new files of db/migrations on the rows of the version that is live,
# and then runs the database tests of that version. It must still work, because
# it is live during the change and for a minute after it. See
# docs/database-changes.md.
#
#   try-new-files.sh BASE    BASE is the commit of main that this one builds on
#
# It uses a second database, "try", next to the local one.
set -euo pipefail

base=$(git rev-parse "$1")
changes=$(git diff --name-status --no-renames "$base" HEAD -- db/migrations)
if [ -z "$changes" ]; then
  echo 'no new migration'
  exit
fi

# A file of main may change only when production refused it. Then the version
# that is live is the one from before that file.
live=$base
while read -r state file; do
  if [ "$state" = A ]; then continue; fi
  echo "::warning file=$file::This file is on main. Change it only when production refused it."
  added=$(git log --diff-filter=A --format=%H "$base" -- "$file" | tail -1)
  if git merge-base --is-ancestor "$added^" "$live"; then live=$(git rev-parse "$added^"); fi
done <<< "$changes"

work=$(mktemp -d)
trap 'git worktree remove --force "$work/live" || true; rm -rf "$work"' EXIT
git worktree add --quiet --detach "$work/live" "$live"

user=finanzapp:finanzapp_dev
migrate() {
  docker compose run --rm --no-deps -e DATABASE_URL="postgres://$user@db:5432/try" "$@" migrate
}
in_live() {
  local url="postgres://$user@localhost:${LOCAL_POSTGRES_PORT:-5432}/try"
  (cd "$work/live" && POSTGRES_URL=$url POSTGRES_URL_NON_POOLING=$url pnpm "$@")
}

echo "The version that is live: $(git log -1 --format='%h %s' "$live")"
docker compose exec -T db psql -q -U finanzapp \
  -c 'DROP DATABASE IF EXISTS try WITH (FORCE)' -c 'CREATE DATABASE try'
migrate -v "$work/live/db/migrations:/live:ro" -e MIGRATIONS=/live
in_live install --frozen-lockfile
in_live reset:test

echo 'The new files on its rows:'
migrate

echo 'Its database tests, after the change:'
in_live test:db
