#!/usr/bin/env bash
# Exercise only the checkout portion of the remote script against a disposable local origin.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sed -n '/^          set -Eeuo pipefail$/,/^          # Прошлый образ/{ /^          # Прошлый образ/d; s/^          //; p; }' .github/workflows/docker.yml |
  sed "s|/tmp/timbagram-deploy.lock|$tmp/deploy.lock|" > "$tmp/update"
grep -q 'current_sha=' "$tmp/update"
bash -n "$tmp/update"
cd "$tmp"
git init -q -b main origin
cd origin
git config user.name test
git config user.email test@example.invalid
echo base > Caddyfile
echo one > app
git add .
git commit -qm base
base=$(git rev-parse HEAD)
git clone -q . ../server
echo two > app
git commit -qam app
target=$(git rev-parse HEAD)
echo upstream > Caddyfile
git commit -qam config
cd ../server
echo local > Caddyfile
inode=$(stat -c %i Caddyfile)
bash ../update "$PWD" '' "$target"
test "$(git rev-parse HEAD)" = "$target"
test "$(cat app)" = two
test "$(stat -c %i Caddyfile)" = "$inode"
expect_stop() {
  if bash ../update "$PWD" '' "$1"; then exit 1; fi
  test "$(git rev-parse HEAD)" = "$target"
  test "$(cat Caddyfile)" = local
}
expect_stop ''
git add Caddyfile
expect_stop "$base"
git restore --staged Caddyfile
echo dirty > app
expect_stop "$base"
test "$(cat app)" = dirty
git restore app Caddyfile
bash ../update "$PWD" '' ''
test "$(cat Caddyfile)" = upstream
echo PASS
