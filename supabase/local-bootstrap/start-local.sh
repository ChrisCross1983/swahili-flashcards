#!/bin/sh
set -eu

# Isolated local CLI project: no linked project or production migration history.
repo_dir=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
work_dir=$(mktemp -d "${TMPDIR:-/tmp}/swahili-supabase-local.XXXXXX")

cd "$work_dir"
unset SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD
supabase init
mkdir -p supabase/migrations
cp "$repo_dir/supabase/local-bootstrap/20260816000000_core.sql" supabase/migrations/20260816000000_core.sql
cp "$repo_dir"/supabase/migrations/*.sql supabase/migrations/

printf 'Local project: %s\n' "$work_dir"
printf 'The original repository migration directory is unchanged.\n'
supabase start
printf '\nRun the SQL tests only against this local project. See docs/STATISTICS-AUDIT.md.\n'
