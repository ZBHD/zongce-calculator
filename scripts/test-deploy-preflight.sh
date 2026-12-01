#!/usr/bin/env bash
set -euo pipefail
DEPLOY_SCRIPT=$(cd "$(dirname "$0")/.." && pwd)/deploy_new_server.sh
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
app="$fixture/app"
mkdir -p "$app/client" "$app/server/uploads" "$app/server/logs" "$fixture/package/client" "$fixture/package/server" "$fixture/bin"
printf old-client > "$app/client/keep.txt"
printf old-server > "$app/server/keep.txt"
printf uploaded-material > "$app/server/uploads/keep.txt"
printf audit-record > "$app/server/logs/keep.txt"
printf 'JWT_SECRET=fixture-secret\n' > "$app/server/.env"
assert_preserved() {
  test "$(< "$app/client/keep.txt")" = old-client
  test "$(< "$app/server/keep.txt")" = old-server
  test "$(< "$app/server/uploads/keep.txt")" = uploaded-material
  test "$(< "$app/server/logs/keep.txt")" = audit-record
  test "$(< "$app/server/.env")" = JWT_SECRET=fixture-secret
}
expect_failure() {
  if APP="$app" ARCHIVE="$1" PATH="$fixture/bin:$PATH" bash "$DEPLOY_SCRIPT" > "$fixture/result.log" 2>&1; then
    printf 'expected deployment failure: %s\n' "$1" >&2
    exit 1
  fi
  assert_preserved
}
expect_failure "$fixture/missing.tar.gz"
printf not-a-tar > "$fixture/invalid.tar.gz"
expect_failure "$fixture/invalid.tar.gz"
tar -czf "$fixture/layout.tar.gz" -C "$fixture/package" client
expect_failure "$fixture/layout.tar.gz"
printf '{}' > "$fixture/package/server/package.json"
printf new-client > "$fixture/package/client/new.txt"
tar -czf "$fixture/valid.tar.gz" -C "$fixture/package" client server
printf '#!/usr/bin/env bash\nexit 1\n' > "$fixture/bin/mariadb"
printf '#!/usr/bin/env bash\nexit 0\n' > "$fixture/bin/pm2"
chmod +x "$fixture/bin/mariadb" "$fixture/bin/pm2"
expect_failure "$fixture/valid.tar.gz"
test -f "$fixture/valid.tar.gz"
test ! -f "$app/client/new.txt"
printf 'deploy preflight fixtures: 4 passed\n'
