#!/usr/bin/env bash
# Empaqueta la extensión en dist/thunder-tags-<versión>.xpi
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json | head -1)
out="dist/thunder-tags-${version}.xpi"

mkdir -p dist
rm -f "$out"
zip -r -q -X "$out" manifest.json background.js src shared popup options icons _locales LICENSE \
  -x '*.DS_Store'
echo "$out"
