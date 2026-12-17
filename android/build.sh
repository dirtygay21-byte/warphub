#!/usr/bin/env bash
# Build the embedded Android package from a production client build. No network during packaging.
set -euo pipefail
cd "$(dirname "$0")/.."
SDK=${ANDROID_HOME:?Set ANDROID_HOME}
BT=${BUILD_TOOLS:-$SDK/build-tools/35.0.0}
JAR=${ANDROID_JAR:-$SDK/platforms/android-35/android.jar}
OUT=${APK_OUTPUT:-$PWD/android/WarpBuilder.apk}
MODE=${1:-preview}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,res/drawable-nodpi,dex}
cp client/dist/offline/icon-512.png "$tmp/res/drawable-nodpi/launcher.png"
cp android/AndroidManifest.xml "$tmp/AndroidManifest.xml"
if [[ $MODE == preview ]]; then
  sed -i 's/package="ru.warphub.builder"/package="ru.warphub.builder.preview"/; s/android:versionName="1.0"/android:versionName="1.0-preview"/' "$tmp/AndroidManifest.xml"
  export WB_STORE="$tmp/preview.p12" WB_PASS=$(openssl rand -hex 32) WB_ALIAS=preview
  keytool -genkeypair -noprompt -storetype PKCS12 -keystore "$WB_STORE" -storepass:env WB_PASS -alias preview -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=WarpBuilder Preview"
elif [[ $MODE == release ]]; then
  : "${WB_STORE:?Specify owner keystore}" "${WB_PASS:?Specify keystore password}" "${WB_ALIAS:?Specify alias}"
else
  echo 'Expected preview or release' >&2; exit 1
fi
if [[ -n ${ECJ:-} ]]; then
  java -jar "$ECJ" -1.8 -proc:none -classpath "$JAR" -d "$tmp/classes" android/src/ru/warphub/builder/*.java
else
  javac -source 8 -target 8 -classpath "$JAR" -d "$tmp/classes" android/src/ru/warphub/builder/*.java
fi
"$BT/d8" --min-api 28 --release --lib "$JAR" --output "$tmp/dex" "$tmp"/classes/ru/warphub/builder/*.class
"$BT/aapt2" compile --dir "$tmp/res" -o "$tmp/res.zip"
"$BT/aapt2" link -I "$JAR" -o "$tmp/base.apk" --manifest "$tmp/AndroidManifest.xml" "$tmp/res.zip"
python3 android/pack.py "$tmp"
"$BT/zipalign" -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
"$BT/apksigner" sign --ks "$WB_STORE" --ks-key-alias "$WB_ALIAS" --ks-pass env:WB_PASS --v4-signing-enabled false --out "$OUT" "$tmp/aligned.apk"
"$BT/apksigner" verify --verbose --print-certs "$OUT"
"$BT/zipalign" -c 4 "$OUT"
sha256sum "$OUT"
