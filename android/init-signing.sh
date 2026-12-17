#!/usr/bin/env bash
# Run once on the owner's trusted Linux machine. stdout goes directly to the owner's clipboard.
set -euo pipefail
umask 077
dir="$HOME/.warpbuilder-signing"
if [[ ! -d "$dir" ]]; then
  mkdir -m 700 "$dir"
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  openssl rand -hex 32 > "$dir/password"
  openssl req -x509 -newkey rsa:3072 -nodes -days 10000 -subj '/CN=WarpBuilder' \
    -keyout "$work/key.pem" -out "$work/cert.pem" 2>"$work/openssl.log"
  openssl pkcs12 -export -in "$work/cert.pem" -inkey "$work/key.pem" -name warpbuilder \
    -out "$dir/signer.p12" -passout "file:$dir/password"
fi
openssl pkcs12 -in "$dir/signer.p12" -noout -passin "file:$dir/password"
if [[ -t 1 ]]; then echo 'Signing key saved. Use a private clipboard pipe.' >&2; exit 1; fi
printf '%s:' "$(cat "$dir/password")"
base64 -w0 "$dir/signer.p12"
