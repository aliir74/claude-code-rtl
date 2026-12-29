#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm ci
export PATH="$PWD/node_modules/.bin:$PATH"
git ls-files -z "*.ts" "*.tsx" | xargs -0 prettier --check
oxlint .
tsc --noEmit
type-coverage --strict --at-least 100
node --test --experimental-test-coverage --test-coverage-include-all --test-coverage-lines=100 --test-coverage-functions=100 --test-coverage-branches=100 --import tsx --test-coverage-include='hooks/*.ts' harness/*.check.ts
git archive -o "$(mktemp -d)/plugin.zip" HEAD -- hooks .claude-plugin
