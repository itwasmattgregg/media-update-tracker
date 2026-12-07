#!/bin/sh
set -e

case "$1" in
  web)
    node dist/migrate.js
    exec node server.js
    ;;
  scheduler)
    exec node dist/scheduler.js
    ;;
  ingest)
    exec node dist/weekly.js
    ;;
  migrate)
    exec node dist/migrate.js
    ;;
  backup)
    shift
    exec node dist/backup.js "$@"
    ;;
  *)
    exec "$@"
    ;;
esac
