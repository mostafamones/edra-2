#!/usr/bin/env bash
set -euo pipefail

# Diff both sides of renames. A missing ref must fail detection instead of skipping CI.
base=${BASE_SHA:?BASE_SHA is required}
head=${HEAD_SHA:?HEAD_SHA is required}
if [[ "$base" == 0000000000000000000000000000000000000000 ]]; then
  base=$(git hash-object -t tree /dev/null)
elif [[ ${GITHUB_EVENT_NAME:-} == pull_request ]]; then
  base=$(git merge-base "$base" "$head")
fi
paths=$(mktemp)
trap 'rm -f "$paths"' EXIT
git diff --no-renames --name-only -z "$base" "$head" > "$paths"

scopes=(web smoke staff student api ui edge database attendance)
declare -A selected=()
enable() {
  local scope
  for scope in "$@"; do selected[$scope]=true; done
}
while IFS= read -r -d '' path; do
  case "$path" in
    *.md|web/docs/*) continue ;;
    .github/workflows/ci.yml|.github/scripts/detect-ci-scope.sh) enable "${scopes[@]}" ;;
    web/supabase/functions/*|web/scripts/edge-*) enable edge ;;
    web/supabase/migrations/*|web/supabase/config.toml|web/scripts/ci/roles.sql|web/scripts/ci/prepare.sql) enable database attendance ;;
    web/scripts/ci/attendance-e2e.toml|web/scripts/attendance-e2e-ci.sh|web/e2e/attendance/*|web/playwright.attendance.config.ts) enable attendance ;;
    web/supabase/tests/*|web/scripts/db-*|web/scripts/ci/*) enable database ;;
    web/e2e/smoke.spec.ts|web/playwright.smoke.config.ts) enable smoke ;;
    web/e2e/golden/*|web/playwright.staff.config.ts) enable staff ;;
    web/e2e/student-portal.spec.ts|web/playwright.student.config.ts) enable student ;;
    web/e2e/api-boundaries.spec.ts|web/playwright.api.config.ts) enable api ;;
    web/e2e/ui/*|web/playwright.ui.config.ts|web/ui-preview/*) enable ui ;;
    web/e2e/*|web/playwright.config.ts) enable smoke staff student api attendance ;;
    web/scripts/*|web/workers-test/*|web/src/*.test.ts|web/src/*.test.tsx) enable web ;;
    web/*) enable web smoke staff student api ui attendance ;;
  esac
done < "$paths"

for scope in "${scopes[@]}"; do
  printf 'run_%s=%s\n' "$scope" "${selected[$scope]:-false}"
done | tee -a "${GITHUB_OUTPUT:?GITHUB_OUTPUT is required}"
