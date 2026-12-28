#!/usr/bin/env bash
# GitHub Actions only: builds a fresh Supabase database on the hosted runner from this checkout's
# migrations, runs the full `npm run test:db` suite against it, and destroys it. It is not a local
# developer stack command and refuses to run anywhere else. Cloud targets are never touched: no
# link, remote push/reset, migration repair or Management API call, and supplied cloud connection
# variables are ignored.
#
# Usage: bash scripts/db-ci.sh
# Exit status: the runner's status (0 passed, 1 a suite failed, 2 rejected before writes), 2 when
# this script refuses to start, or the failing startup/bootstrap command's status.
set -euo pipefail
cd "$(dirname "$0")/.."

reject() { echo "db-ci: $*" >&2; exit 2; }

[ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] \
  || reject "runs only on a GitHub-hosted Actions runner; use the CI / database job"
[ -n "${RUNNER_TEMP:-}" ] && [ -d "$RUNNER_TEMP" ] || reject "RUNNER_TEMP is not an existing directory"
for tool in supabase psql docker; do command -v "$tool" >/dev/null || reject "$tool is required on PATH"; done

# Only this script's loopback instance is a valid target here.
unset EDRA_DB_TEST_URL EDRA_DB_TEST_TARGET EDRA_DB_TEST_CONN NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY VITE_SUPABASE_URL VITE_SUPABASE_PUBLISHABLE_KEY \
  SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_PROJECT_ID DATABASE_URL PGHOST PGHOSTADDR PGPORT PGUSER PGPASSWORD PGDATABASE \
  PGOPTIONS PGSERVICE PGSERVICEFILE DOCKER_HOST DOCKER_CONTEXT DOCKER_TLS_VERIFY DOCKER_CERT_PATH

run_id="$(printf '%s-%s' "${GITHUB_RUN_ID:-0}" "${GITHUB_RUN_ATTEMPT:-1}" | tr -cd '0-9-')"
project="edra-db-check-$run_id-$(od -An -N2 -tx1 /dev/urandom | tr -d ' \n')"
work="$(mktemp -d "$RUNNER_TEMP/edra-db-XXXXXX")"
pick_port() {
  node -e 'const net = require("node:net"); const server = net.createServer(); server.listen(0, "127.0.0.1", () => { console.log(server.address().port); server.close(); });'
}
db_port="$(pick_port)"
shadow_port="$(pick_port)"
while [ "$shadow_port" = "$db_port" ]; do shadow_port="$(pick_port)"; done
# Keep each disposable database isolated when several jobs share a runner or a hosted worker.
conn="postgresql://postgres:postgres@127.0.0.1:$db_port/postgres"

# Only the CI config, its bootstrap SQL and timestamped migrations: no .temp, .branches, .env*,
# linked-project metadata, seeds or the unnumbered legacy foundation.sql.
mkdir -p "$work/supabase/migrations"
sed -e "s/^project_id = .*/project_id = \"$project\"/" \
  -e "s/^port = 54322$/port = $db_port/" \
  -e "s/^shadow_port = 54320$/shadow_port = $shadow_port/" \
  scripts/ci/supabase.toml >"$work/supabase/config.toml"
cp scripts/ci/roles.sql "$work/supabase/roles.sql"
# Upgrade replay: migrations from UPGRADE_FROM on run after legacy fixtures exist (see "replaying").
# shortcut: one fixed upgrade point for the lesson rename; move it when another rename needs replay evidence.
UPGRADE_FROM=20261212120000
for migration in supabase/migrations/[0-9]*_*.sql; do
  if [[ "$(basename "$migration")" < "$UPGRADE_FROM" ]]; then cp "$migration" "$work/supabase/migrations/"; fi
done

started=false
cleanup() {
  local status=$?
  trap - EXIT
  if $started; then
    if [ "$status" -ne 0 ]; then
      echo "db-ci: failed (exit $status); last database log lines:" >&2
      docker logs --tail 200 "supabase_db_$project" 2>&1 | sed 's/^/  /' >&2 || true
    fi
    if supabase stop --workdir "$work" --project-id "$project" --no-backup; then
      echo "db-ci: removed project $project"
    else
      echo "db-ci: cleanup of project $project failed" >&2
      [ "$status" -ne 0 ] || status=1
    fi
  fi
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT

phase() { echo "db-ci: $1 (${SECONDS}s elapsed)"; }

echo "db-ci: project $project, $(ls "$work/supabase/migrations" | wc -l | tr -d ' ') migrations"
echo "db-ci: supabase $(supabase --version | head -1), $(psql --version)"
phase "starting database"
started=true
supabase db start --workdir "$work"
docker ps --filter "name=^supabase_db_$project\$" --format 'db-ci: database image {{.Image}}'

phase "verifying bootstrap and marking target"
psql "$conn" -X -q -tA -v ON_ERROR_STOP=1 -v target="$project" -f scripts/ci/prepare.sql

phase "replaying migrations from $UPGRADE_FROM over legacy data"
psql "$conn" -X -q -tA -v ON_ERROR_STOP=1 -f scripts/ci/lesson-rename-seed.sql
for migration in supabase/migrations/[0-9]*_*.sql; do
  if [[ "$(basename "$migration")" < "$UPGRADE_FROM" ]]; then continue; fi
  psql "$conn" -X -q -tA -v ON_ERROR_STOP=1 -f "$migration"
  name="$(basename "$migration" .sql)"
  psql "$conn" -X -q -tA -v ON_ERROR_STOP=1 -c "insert into supabase_migrations.schema_migrations(version,name) values('${name%%_*}','${name#*_}')"
done
psql "$conn" -X -q -tA -v ON_ERROR_STOP=1 -f scripts/ci/lesson-rename-upgrade.sql

if [ -n "${EDRA_DB_TYPES_OUTPUT:-}" ]; then
  phase "exporting types from the isolated schema"
  supabase gen types typescript --db-url "$conn" --schema public >"$EDRA_DB_TYPES_OUTPUT"
fi

phase "running database suites"
EDRA_DB_TEST_URL="$conn" EDRA_DB_TEST_TARGET="$project" EDRA_DB_TEST_PORT="$db_port" bash scripts/db-test.sh
phase "database suites passed"
# Development academy loaders, each in a rolled-back transaction. v8 and refresh also check the named students
# against the real staff Progress/Online activity reads where installed, else that they are absent.
academy_fixtures() {
  local schema="$1" reads="$2"; shift 2
  for recipe in "$@"; do
    node scripts/dev-academy/database-fixture.mjs "$recipe" >"$work/dev-academy.sql"
    psql "$conn" -X -q -tA -v ON_ERROR_STOP=1 -f "$work/dev-academy.sql" >"$work/dev-academy.log" 2>&1 || {
      tail -40 "$work/dev-academy.log"
      exit 1
    }
    if [ "$recipe" = edra-dev-v8 ] || [ "$recipe" = refresh ]; then
      node scripts/dev-academy/database-fixture.mjs examples "$recipe" "$reads" <"$work/dev-academy.log"
    fi
    echo "db-ci: $recipe loader and baseline passed on $schema schema (rolled back)"
  done
}

# Student progress (finishes, staff Progress/Online activity) may not be on this base yet. Until it is, a second
# pass overlays its pinned migration on this disposable database only; deployed migrations are unchanged.
# shortcut: pinned to the feat/student-progress commit; drop the overlay once that migration is on main.
PROGRESS_MIGRATION=supabase/migrations/20261213100000_student_progress.sql
PROGRESS_COMMIT=89b890b59065894a3af382b0bc26f083a32e298a
PROGRESS_SHA256=0d5b841efdc30d1046f49c4edb1301acd6b5d0b59d3deb393766b2a085e96601

phase "verifying development academy loaders (legacy, expanded, answer-level, curriculum, in-place refresh)"
if [ -f "$PROGRESS_MIGRATION" ]; then
  academy_fixtures "base (student progress included)" installed edra-dev-v3 edra-dev-v4 edra-dev-v5 edra-dev-v6 edra-dev-v7 edra-dev-v8 refresh
else
  academy_fixtures "base (no student progress)" absent edra-dev-v3 edra-dev-v4 edra-dev-v5 edra-dev-v6 edra-dev-v7 edra-dev-v8 refresh
  phase "overlaying pinned student progress migration ${PROGRESS_COMMIT:0:8} (disposable database only)"
  git fetch --quiet --no-tags --depth=1 origin "$PROGRESS_COMMIT"
  git show "$PROGRESS_COMMIT:web/$PROGRESS_MIGRATION" >"$work/student-progress.sql"
  echo "$PROGRESS_SHA256  $work/student-progress.sql" | sha256sum -c --quiet -
  psql "$conn" -X -q -tA -v ON_ERROR_STOP=1 -f "$work/student-progress.sql"
  academy_fixtures "student progress overlay" installed edra-dev-v8 refresh
fi
