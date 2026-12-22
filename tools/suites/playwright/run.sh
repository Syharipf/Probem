#!/bin/sh
set -eu
status=0
node node_modules/@playwright/test/cli.js test >&2 || status=$?
# An assertion failure has a valid report. Browser startup errors must not pass as test failures.
node - "$status" <<'JS'
const report = require('/tmp/results.json');
const result = report.suites[0]?.specs[0]?.tests[0]?.results[0];
if (report.errors?.length || !result || !(
  (process.argv[2] === '0' && result.status === 'passed') ||
  (process.argv[2] === '1' && result.status === 'failed' && result.error?.message?.includes('expect('))
)) process.exit(1);
process.stdout.write(JSON.stringify(report));
JS
