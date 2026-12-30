#!/bin/sh
# Loads supabase/schema.sql into a throwaway PostgreSQL and checks the access rules.
set -e
BIN=${PGBIN:-/usr/lib/postgresql/16/bin}
DIR=$(mktemp -d)
RUN=""
[ "$(id -u)" = 0 ] && { chown postgres "$DIR"; RUN="runuser -u postgres --"; }
$RUN $BIN/initdb -D "$DIR/db" -U postgres >/dev/null
$RUN $BIN/pg_ctl -D "$DIR/db" -o "-k $DIR -c listen_addresses=" -l "$DIR/log" -w start >/dev/null
trap '$RUN $BIN/pg_ctl -D "$DIR/db" -m immediate stop >/dev/null' EXIT
psql -q -h "$DIR" -U postgres -v ON_ERROR_STOP=1 \
  -f tests/stub.sql -f supabase/schema.sql \
  -f supabase/update-2.sql -f supabase/update-2.sql -f tests/rules.sql
