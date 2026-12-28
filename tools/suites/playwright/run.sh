#!/bin/sh
set -eu
status=0
set --
if [ -n "${PROBEM_CASE_KEYS:-}" ]; then
    node -e 'const keys=JSON.parse(process.env.PROBEM_CASE_KEYS); if (JSON.stringify(keys)!=="[\"chromium/cart.spec.ts/Checkout\"]") process.exit(1)'
    set -- --grep 'Checkout$'
fi
node node_modules/@playwright/test/cli.js test "$@" >&2 || status=$?
# An assertion failure has a valid report. Browser startup errors must not pass as test failures.
node - "$status" <<'JS'
const report = require('/tmp/results.json');
const fs = require('node:fs');
const path = require('node:path');
const result = report.suites[0]?.specs[0]?.tests[0]?.results[0];
if (report.errors?.length || !result || !(
  (process.argv[2] === '0' && result.status === 'passed') ||
  (process.argv[2] === '1' && result.status === 'failed' && result.error?.message?.includes('expect('))
)) process.exit(1);
for (const artifact of result.attachments ?? []) {
    const source = artifact.path && path.resolve(artifact.path);
    if (!source || !source.startsWith('/tmp/results/') ||
        !['image/png', 'application/zip'].includes(artifact.contentType)) continue;
    const stat = fs.lstatSync(source);
    if (stat.isFile() && stat.size > 0 && stat.size <= 1024 * 1024) {
        artifact.body = fs.readFileSync(source).toString('base64');
    }
    delete artifact.path;
}
process.stdout.write(JSON.stringify(report));
JS
