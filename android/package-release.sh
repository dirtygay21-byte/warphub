#!/usr/bin/env bash
# Called only by the trusted production build. Never place signing material in client/dist.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
: "${WB_ANDROID_SIGNING:?Set WB_ANDROID_SIGNING in repository Actions secrets}"
export WB_STORE="$work/signer.p12" WB_ALIAS=warpbuilder
export WB_PASS="${WB_ANDROID_SIGNING%%:*}"
[[ "$WB_PASS" =~ ^[0-9a-f]{64}$ ]] || { echo "Invalid Android signing configuration" >&2; exit 1; }
printf '%s' "${WB_ANDROID_SIGNING#*:}" | base64 -d > "$WB_STORE"
unset WB_ANDROID_SIGNING
export APK_OUTPUT="$work/WarpBuilder.apk"
bash android/build.sh release
install -Dm644 "$APK_OUTPUT" client/dist/downloads/WarpBuilder.apk
chmod 755 client/dist/downloads
