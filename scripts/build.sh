#!/usr/bin/env bash
# Empaqueta la extensión en dist/thunder-tags-<versión>.xpi
#
# Si existen GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET (en el entorno o en un
# fichero .env sin versionar), se integran en el paquete para que los usuarios
# solo tengan que pulsar «Conectar con Gmail».
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' manifest.json | head -1)
out="$PWD/dist/thunder-tags-${version}.xpi"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

cp -R manifest.json background.js src shared popup options display experiments icons _locales LICENSE "$stage/"

if [ -n "${GOOGLE_CLIENT_ID:-}" ] && [ -n "${GOOGLE_CLIENT_SECRET:-}" ]; then
  node -e '
    let clientId = process.env.GOOGLE_CLIENT_ID.trim();
    let clientSecret = process.env.GOOGLE_CLIENT_SECRET.trim();
    const isId = (v) => /\.apps\.googleusercontent\.com$/.test(v);
    // Es fácil guardarlos cruzados: si lo están, se colocan bien.
    if (!isId(clientId) && isId(clientSecret)) {
      [clientId, clientSecret] = [clientSecret, clientId];
      console.error("AVISO: GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET estaban intercambiados; se han corregido");
    }
    if (!isId(clientId) || isId(clientSecret) || /\s/.test(clientSecret)) {
      console.error("ERROR: GOOGLE_CLIENT_ID debe terminar en .apps.googleusercontent.com y GOOGLE_CLIENT_SECRET ser el secreto del cliente");
      process.exit(1);
    }
    require("fs").writeFileSync(
      process.argv[1],
      "export const BUILTIN = " + JSON.stringify({ clientId, clientSecret }) + ";\n"
    );
  ' "$stage/src/credentials.js"
  echo "Cliente OAuth integrado en el paquete" >&2
else
  echo "AVISO: sin GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET; cada usuario tendrá que indicar su propio cliente OAuth" >&2
fi

mkdir -p dist
rm -f "$out"
(cd "$stage" && zip -r -q -X "$out" . -x '*.DS_Store')
echo "${out#"$PWD"/}"
