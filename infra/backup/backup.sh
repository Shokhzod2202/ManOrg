#!/bin/sh
# Daily backup of the database, proved by restoring it. Decision:
# docs/decisions/2026-12-30-db-backup.md; how to use it: infra/backup/README.md.
#
#   backup.sh run                     one backup now
#   backup.sh loop                    one every day at BACKUP_AT, and at once when the last is old
#   backup.sh healthy                 exit 0 when the last proved backup is under 26 hours old
#   backup.sh restore-to FILE NEW_DB  puts a backup into a new database; never into one that exists
#
# It only reads the live database. The proof runs in a small PostgreSQL of its own that exists for a
# minute. The PG* variables name a superuser: row-level security hides rows from every other role, so
# a backup by the app's roles would be missing data.
set -eu
umask 077

DIR=${BACKUP_DIR:-/backups}
KEEP=${BACKUP_KEEP_DAYS:-30}
AT=${BACKUP_AT:-03:30}
FILES=${BACKUP_FILES_DIR:-}
DB=${PGDATABASE:-manorg}
# KST-9 is Seoul time and works without time zone files.
export TZ="${TZ:-KST-9}" PGCONNECT_TIMEOUT=15
# Debian and Ubuntu keep initdb and pg_ctl outside the PATH.
for b in /usr/lib/postgresql/16/bin /usr/local/bin; do [ -x "$b/initdb" ] && PATH=$b:$PATH; done
[ -z "${BACKUP_PG_BIN:-}" ] || PATH=$BACKUP_PG_BIN:$PATH
export PATH

say() { echo "$(date '+%F %T') $*"; }
fail() { say "FAILED: $*" >&2; exit 1; }
live() { psql -XAtq -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
# PostgreSQL refuses to run as root.
as_pg() { if [ "$(id -u)" = 0 ]; then su -s /bin/sh -c "$1" postgres; else sh -c "$1"; fi; }

# Tables that hold at least one row, one name per line.
FILLED="SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND xpath_exists('/table/row', query_to_xml(format('SELECT 1 FROM public.%I LIMIT 1', c.relname),
      false, false, ''))
  ORDER BY 1"
MIGRATIONS='SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL'

prove() { # FILE: restores it into a PostgreSQL of its own and looks inside
  work=$(mktemp -d /tmp/backup-proof.XXXXXX)
  trap 'as_pg "PATH=$PATH pg_ctl -D $work/data -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
  cp "$1" "$work/dump"
  [ "$(id -u)" = 0 ] && chown -R postgres "$work"
  as_pg "PATH=$PATH initdb -D $work/data -U postgres -A trust -E UTF8 --no-sync" >"$work/log" 2>&1 ||
    fail 'the proof database did not start'
  as_pg "PATH=$PATH pg_ctl -D $work/data -w -l $work/server.log \
    -o \"-c listen_addresses='' -k $work -c fsync=off -c shared_buffers=32MB\" start" >/dev/null ||
    fail 'the proof database did not start'
  proof="env -u PGPASSWORD PGHOST=$work PGPORT=5432 PGUSER=postgres"
  for role in manorg_owner manorg_app; do $proof psql -Xq -d postgres -c "CREATE ROLE $role"; done
  $proof createdb proof
  $proof pg_restore --exit-on-error -d proof "$work/dump" || fail 'the backup could not be restored'
  $proof psql -XAtq -d proof -c "$MIGRATIONS" >"$work/migrations"
  $proof psql -XAtq -d proof -c "$FILLED" >"$work/filled"
  [ "$(cat "$work/migrations")" -ge "$before_migrations" ] || fail 'the backup is older than the database'
  echo "$before_filled" | while read -r table; do
    [ -z "$table" ] || grep -qx "$table" "$work/filled" || fail "table $table came back empty"
  done
  tables=$(grep -c . "$work/filled" || true)
  as_pg "PATH=$PATH pg_ctl -D $work/data -m immediate stop" >/dev/null 2>&1 || true
  rm -rf "$work"
  trap - EXIT
}

run() {
  mkdir -p "$DIR"
  [ "$(live "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user")" = t ] ||
    fail 'this database user cannot see every row; use the postgres superuser'
  before_migrations=$(live "$MIGRATIONS")
  before_filled=$(live "$FILLED")
  name=manorg-$(date +%Y%m%d-%H%M%S).dump
  part=$DIR/.$name.part
  rm -f "$DIR"/.manorg-*.dump.part
  pg_dump -Fc -d "$DB" -f "$part" || fail 'pg_dump'
  prove "$part"
  # Only a backup that was restored gets its real name.
  mv "$part" "$DIR/$name"
  if [ -n "$FILES" ]; then
    mkdir -p "$DIR/files"
    # Pictures and proofs never change once saved: copy the new ones, remove none.
    cp -Rpu "$FILES/." "$DIR/files/" || fail 'copying the files'
  fi
  date +%s >"$DIR/last-ok"
  clean
  say "OK $name ($(du -h "$DIR/$name" | cut -f1), $tables tables with data came back)"
}

# Backups older than KEEP days go, but the seven newest always stay.
clean() {
  # shellcheck disable=SC2010 # our own file names, matched whole
  ls -1 "$DIR" | grep -E '^manorg-[0-9]{8}-[0-9]{6}\.dump$' | sort -r | tail -n +8 | while read -r f; do
    [ -n "$(find "$DIR/$f" -mtime +"$KEEP")" ] && rm -f "$DIR/$f"
    true
  done
}

age() { [ -s "$DIR/last-ok" ] && echo $(($(date +%s) - $(cat "$DIR/last-ok"))) || echo 999999999; }

case ${1:-} in
  run) run ;;
  healthy) [ "$(age)" -lt 93600 ] ;;
  loop)
    tried=
    while :; do
      today=$(date +%F)
      # The night's backup, or one at once after the computer was off. A failed one is tried again
      # an hour later.
      if [ "$tried" != "$today-$(date +%H)" ] &&
        { [ "$(age)" -ge 86400 ] || { [ "$(date +%H:%M)" = "$AT" ] && [ "$(age)" -ge 3600 ]; }; }; then
        tried=$today-$(date +%H)
        sh "$0" run || true
      fi
      sleep 30
    done
    ;;
  restore-to)
    file=${2:?which backup file}
    new=${3:?the name of a new database}
    [ -f "$file" ] || fail "no file $file"
    psql -XAtq -d postgres -v name="$new" <<'SQL' | grep -q 1 && fail "$new exists already; choose a new name"
SELECT 1 FROM pg_database WHERE datname = :'name';
SQL
    createdb -O manorg_owner "$new"
    pg_restore --exit-on-error -d "$new" "$file"
    psql -Xq -d "$new" -v name="$new" <<'SQL'
GRANT CONNECT ON DATABASE :"name" TO manorg_app;
SQL
    say "OK restored into $new; the live database was not touched"
    ;;
  *) sed -n '5,8p' "$0"; exit 2 ;;
esac
