#!/bin/sh
# Build only. No automatic profile approval or project changes.
set -eu
cd "$(dirname "$0")"
profile=${1:-}
case "$profile" in
  playwright|jmeter|newman|k6|axe|selenium|lighthouse|cypress) ;;
  *) echo "Usage: $0 playwright|jmeter|newman|k6|axe|selenium|lighthouse|cypress" >&2; exit 2 ;;
esac
context=$(mktemp -d)
trap 'rm -rf "$context"' EXIT
cp "$profile/Containerfile" "$context/"
case "$profile" in
  playwright|jmeter) cp "$profile/run.sh" "$context/" ;;
  *) cp fixture.mjs "$profile/run.mjs" "$context/" ;;
esac
case "$profile" in
  k6) cp k6/checkout.js "$context/" ;;
  cypress) cp cypress/checkout.cy.js cypress/cypress.config.cjs cypress/run.sh "$context/" ;;
  playwright) cp "$profile/cart.spec.ts" "$profile/playwright.config.ts" "$context/" ;;
  jmeter)
    cp "$profile/catalog.json" "$profile/catalog.jmx" "$context/"
    archive=apache-jmeter-5.6.3.tgz
    curl --fail --show-error --location --proto '=https' --retry 2 \
      --output "$context/$archive" "https://dlcdn.apache.org/jmeter/binaries/$archive" ||
    curl --fail --show-error --location --proto '=https' --retry 2 \
      --output "$context/$archive" "https://archive.apache.org/dist/jmeter/binaries/$archive"
    ;;
esac
image="localhost/probem-$profile:sample"
podman build -t "$image" "$context"
podman image inspect --format '{{.Id}}' "$image"
