#!/usr/bin/env bash
# Starts the built app with the current env, runs the preview login guard
# spec against it (or GUARD_SPEC), then stops it. Used by preview-login-guard.yml.
set -euo pipefail
mkdir -p e2e-out
node_modules/.bin/next start > e2e-out/server.log 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null || true; wait $pid 2>/dev/null || true' EXIT
# Any answer means it is up (the preview gate run answers 401).
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3000 && break; sleep 1; done
curl -s -o /dev/null http://localhost:3000 || { cat e2e-out/server.log; exit 1; }
npx playwright test "${GUARD_SPEC:-e2e/preview-login-guard.spec.ts}" --reporter=list --retries=0
