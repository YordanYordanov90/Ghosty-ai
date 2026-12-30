#!/usr/bin/env bash
# Mirrors .github/workflows/quality.yml for local or staging rehearsal.
set -euo pipefail
cd "$(dirname "$0")/.."

DATABASE_URL="${DATABASE_URL:?Set DATABASE_URL to a disposable Postgres database}"
export DATABASE_URL
export AI_TEST_DATABASE_URL="${AI_TEST_DATABASE_URL:-$DATABASE_URL}"

npm ci
npm run db:migrate
npm run lint
npx tsc --noEmit
npm test
export NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-pk_test_ZHVtbXkuY2xlcmsuYWNjb3VudHMuZGV2JA}"
export CLERK_SECRET_KEY="${CLERK_SECRET_KEY:-sk_test_dummy}"
export NEXT_PUBLIC_LIVEBLOCKS_PUBLIC_KEY="${NEXT_PUBLIC_LIVEBLOCKS_PUBLIC_KEY:-pk_test_dummy}"
export LIVEBLOCKS_SECRET_KEY="${LIVEBLOCKS_SECRET_KEY:-sk_test_dummy}"
export BLOB_READ_WRITE_TOKEN="${BLOB_READ_WRITE_TOKEN:-dummy}"
export TRIGGER_SECRET_KEY="${TRIGGER_SECRET_KEY:-tr_dev_dummy}"
export TRIGGER_PROJECT_REF="${TRIGGER_PROJECT_REF:-proj_dummy}"
export OPENAI_API_KEY="${OPENAI_API_KEY:-dummy}"
npm run build

echo "ci-verify: all steps passed"