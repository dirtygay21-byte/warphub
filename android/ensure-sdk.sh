#!/usr/bin/env bash
set -euo pipefail
sdk=${ANDROID_HOME:?Set ANDROID_HOME}
ready() {
  local bin="$sdk/build-tools/35.0.0" tool
  [[ -s "$sdk/platforms/android-35/android.jar" ]] || return 1
  for tool in aapt2 d8 zipalign apksigner; do
    [[ -x "$bin/$tool" ]] || return 1
  done
}
if ready; then exit 0; fi
manager="$sdk/cmdline-tools/latest/bin/sdkmanager"
if [[ ! -x "$manager" ]]; then
  manager=$(command -v sdkmanager || find "$sdk/cmdline-tools" -type f -name sdkmanager -executable | sort -V | tail -1)
fi
[[ -x "$manager" ]] || { echo "Android SDK command-line tools unavailable in $sdk" >&2; exit 1; }
"$manager" --sdk_root="$sdk" 'platforms;android-35' 'build-tools;35.0.0'
ready || { echo "Android 35 installation incomplete" >&2; exit 1; }
