#!/usr/bin/env bash
set -euo pipefail

DATABASE_URL="${DATABASE_URL:-/data/app.db}"
export DATABASE_URL

mkdir -p "$(dirname "$DATABASE_URL")"

echo "Running database migrations..."
npx tsx src/db/migrate.ts

if [[ "${ENABLE_CRON:-1}" == "1" ]]; then
  echo "Starting supercronic for weekly ingest..."
  supercronic /app/crontab &
fi

echo "Starting Next.js on ${HOSTNAME:-0.0.0.0}:${PORT:-3000}..."
exec npm run start
