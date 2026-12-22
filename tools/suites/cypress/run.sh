#!/bin/sh
set -eu
node run.mjs >&2
cat /tmp/checkout.xml
