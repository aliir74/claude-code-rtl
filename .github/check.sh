#!/usr/bin/env bash
# The full check suite, the same locally and in CI. See CHECKS.md.
set -euo pipefail
cd "$(dirname "$0")/.."
npm ci
export PATH="$PWD/node_modules/.bin:$PATH"

git ls-files -z '*.ts' '*.mts' | xargs -0 prettier --check
# A lint rule can be switched off by the comment it bans, so look for those comments directly.
suppressions='(oxlint|eslint)-(disable|enable)|type-coverage:ignore|prettier-ignore|@ts-(ignore|expect-error|nocheck)|(istanbul|v8|c8) ignore|node:coverage|pragma: no (cover|branch)|# *(noqa|type: *ignore|mypy:|ruff:|fmt:)'
if git grep --untracked -nE "$suppressions" -- '*.ts' '*.mts' ':!.claude/types'; then
  echo "Suppression comments are not allowed." >&2
  exit 1
fi
oxlint .
tsc
tsc -p harness
for project in tsconfig.json harness/tsconfig.json; do
  type-coverage -p "$project" --strict --at-least 100 --detail --ignore-files '.claude/types/**'
done
vitest run --coverage
tsx --test harness/*.check.ts

# The Claude CLI, with an empty home so no login or personal setting is involved.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/home" "$work/plugin"
plugin() {
  HOME="$work/home" CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1 DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 claude plugin "$@"
}
plugin test .
# Checks the marketplace manifest. Not strict: the repo root holds files the plugin does not ship.
plugin validate .
# The plugin as shipped. marketplace.json is left out or the validator would read it instead.
cp -R hooks README.md LICENSE "$work/plugin/"
mkdir "$work/plugin/.claude-plugin"
cp .claude-plugin/plugin.json "$work/plugin/.claude-plugin/"
plugin validate --strict "$work/plugin"
