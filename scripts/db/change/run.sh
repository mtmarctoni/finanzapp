#!/usr/bin/env bash
# Runs the new files of db/migrations on one database, oldest first, each with
# the check of one-file.sql. See docs/database-changes.md.
#
#   run.sh          run the new files
#   run.sh new      print their names
#   run.sh status   print every file and its state
#
#   DATABASE_URL    the database
#   MIGRATIONS      another folder instead of db/migrations
#   BUSY_SECONDS    how long to wait for a table that the app is using (10)
#   FILE_SECONDS    how long one file may take, because the app waits for it (30)
#   OTHER_FILES     "yes": the list may name files that the folder does not have
#   SHOW_ERRORS     "yes": print what Postgres says. That can hold values and the
#                   address, so never set it where others can read the output
set -euo pipefail
export LC_ALL=C PGCLIENTENCODING=UTF8 PGCONNECT_TIMEOUT=15

mode=${1:-run}
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# What Postgres says goes into a file, and only reason() looks into it.
sql() {
  local detail=sqlstate
  if [ "${SHOW_ERRORS:-}" = yes ]; then detail=verbose; fi
  psql "${DATABASE_URL:-}" -X -q -A -t -v ON_ERROR_STOP=1 -v VERBOSITY="$detail" \
    "$@" 2> "$work/said"
}

show_errors() {
  if [ "${SHOW_ERRORS:-}" = yes ]; then cat "$work/said" >&2; fi
}

stop() {
  echo "STOP: $1"
  exit 1
}

reason() {
  local code
  code=$(sed -nE 's/^.*ERROR: +([0-9A-Z]{5}).*$/\1/p' "$work/said" | tail -1)
  case "$code" in
    '') echo 'no connection to the database, or it ended' ;;
    23502) echo "an old row has no value where the file asks for one (error $code)" ;;
    23503) echo "a row points to another one that does not exist (error $code)" ;;
    23505) echo "two rows have a value that only one may have (error $code)" ;;
    23514) echo "a row breaks a new rule (error $code)" ;;
    55P03) echo "a table was in use for too long, so try again (error $code)" ;;
    57014) echo "it took too long, and the app waits while it runs (error $code)" ;;
    *) echo "error $code" ;;
  esac
}

case "${DATABASE_URL:-}" in
  '') stop 'DATABASE_URL is empty' ;;
  *-pooler.*) stop 'this address goes through a pooler; a change needs the direct one' ;;
esac

cd "${MIGRATIONS:-$here/../../../db/migrations}"
shopt -s nullglob
files=(*)
[ "${#files[@]}" -gt 0 ] || stop 'the folder has no files'
for file in "${files[@]}"; do
  [[ $file =~ ^[0-9]{8}_[a-z0-9_]+\.sql$ ]] ||
    stop "the name \"$file\" is not like 20270131_add_note.sql"
done
# From here on only these copies count, also when somebody edits a file meanwhile.
cp "${files[@]}" "$work"
cd "$work"
sha256sum "${files[@]}" > "$work/files"

sql > "$work/list" <<'SQL' || { show_errors; stop "$(reason)"; }
SELECT to_regclass('public.schema_migrations') IS NOT NULL AS has_list,
       EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public') AS has_tables \gset
\if :has_list
  SELECT checksum || '  ' || name FROM public.schema_migrations;
\elif :has_tables
  \echo no-list
\else
  \echo empty
\endif
SQL
start=$(head -n 1 "$work/list")
[ "$start" != no-list ] ||
  stop 'the database has tables, but no list of the files that ran (schema_migrations)'

# One line for each file: its state and its name.
awk '
  FILENAME == ARGV[1] { list[$2] = $1; next }
  !($2 in list) { print "new", $2; next }
  { print (list[$2] == $1 ? "done" : "changed"), $2; delete list[$2] }
  END { for (name in list) if (name != "") print "gone", name }
' "$work/list" "$work/files" | sort -k 2 > "$work/states"
names() { awk -v state="$1" '$1 == state { print $2 }' "$work/states"; }

if [ "$mode" = status ]; then
  awk '{ printf "%-8s %s\n", $1, $2 }' "$work/states"
  exit
fi

changed=$(names changed | paste -s -d ' ' -)
[ -z "$changed" ] ||
  stop "$changed changed after it ran here. Put it back, and write a new file instead"
gone=$(names gone | paste -s -d ' ' -)
[ -z "$gone" ] || [ "${OTHER_FILES:-}" = yes ] ||
  stop "$gone ran here, but the folder does not have it"

mapfile -t new < <(names new)
if [ "$mode" = new ]; then
  [ "${#new[@]}" -eq 0 ] || printf '%s\n' "${new[@]}"
  exit
fi
[ "${#new[@]}" -gt 0 ] || { echo 'nothing new'; exit; }
# After a stop, the counter could be behind its rows, and the app could not save any.
for name in "${new[@]}"; do
  ! grep -qiw setval "$name" ||
    stop "$name uses setval, which Postgres does not undo. See \"Set a counter\" in docs/database-changes.md"
done

report=on
if [ "$start" = empty ]; then
  report=off
  sql <<'SQL' || { show_errors; stop "$(reason)"; }
CREATE TABLE public.schema_migrations (
  name       VARCHAR(255) PRIMARY KEY,
  checksum   CHAR(64)     NOT NULL,
  applied_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
  -- true when the file had run by hand before the list existed
  baselined  BOOLEAN      NOT NULL DEFAULT false
);
SQL
fi

for name in "${new[@]}"; do
  echo "$name"
  sum=$(awk -v name="$name" '$2 == name { print $1 }' "$work/files")
  if CHANGE_FILE=$name sql -v name="$name" -v sum="$sum" -v report="$report" \
    -v busy="${BUSY_SECONDS:-10}" -v limit="${FILE_SECONDS:-30}s" -f "$here/one-file.sql"; then
    echo '  done'
  elif grep -q 'ERROR: *STOP1' "$work/said"; then
    echo '  undone'
    exit 1
  else
    echo "  undone: $(reason)"
    show_errors
    exit 1
  fi
done
