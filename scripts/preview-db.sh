#!/bin/sh
set -eu

root=/tmp/worksphere-preview-pg
bin=/usr/lib/postgresql/14/bin
port=15432

case "$1" in
  ready)
    "$bin/psql" -X -h "$root/socket" -p "$port" -U root -d worksphere_preview -Atqc 'SELECT 1' >/dev/null 2>&1
    ;;
  start)
    if [ ! -d "$root" ]; then
      mkdir -m 700 "$root"
      chown postgres:postgres "$root"
    fi
    install -d -m 700 -o postgres -g postgres "$root/socket"
    if [ ! -f "$root/data/PG_VERSION" ]; then
      runuser -u postgres -- "$bin/initdb" -D "$root/data" --locale=C.UTF-8 --encoding=UTF8 --auth-local=peer --auth-host=scram-sha-256 --no-instructions
    fi
    if ! runuser -u postgres -- "$bin/pg_ctl" -D "$root/data" status >/dev/null; then
      runuser -u postgres -- "$bin/pg_ctl" -D "$root/data" -o "-c listen_addresses='' -k $root/socket -p $port" -l "$root/postgres.log" -w start
    fi
    as_postgres() { runuser -u postgres -- "$bin/psql" -X -v ON_ERROR_STOP=1 -h "$root/socket" -p "$port" -d postgres "$@"; }
    if [ "$(as_postgres -Atqc "SELECT 1 FROM pg_roles WHERE rolname='root'")" != 1 ]; then
      as_postgres -c 'CREATE ROLE root LOGIN'
    fi
    if [ "$(as_postgres -Atqc "SELECT 1 FROM pg_database WHERE datname='worksphere_preview'")" != 1 ]; then
      as_postgres -c 'CREATE DATABASE worksphere_preview OWNER root'
    fi
    ;;
esac
