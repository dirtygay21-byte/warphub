# WarpBuilder for Android

Android 9+, current Android System WebView. The APK embeds the offline client built from the same commit as the Mini App, including maps. It contains no Telegram credentials or private roster database. The first launch requires a connection and a ten-minute pairing code from WarpBuilder in Telegram. Choose a new local password. Wait for the save confirmation before switching to airplane mode. The server-issued access period is unchanged. Automatic renewal on reconnect is outside this version.

## Build from the repository root

Use Linux, Python 3.9+, JDK 17, Android SDK Platform 35 and Build Tools 35.0.0. Set ANDROID_HOME. Install the same client dependencies as the Mini App.

```sh
(cd client && VITE_EXECUTION_CONFIG=production VITE_BACKEND_API_URL=/api bun run build)
bash android/build.sh preview
```

Preview uses a temporary key and a separate application ID. Export rosters before uninstalling. A later preview cannot update a preview signed with a different key. Never distribute a preview as the stable build.

For a stable release, increment versionCode for each update, set WB_STORE to the absolute path of an owner-controlled PKCS12 keystore, WB_ALIAS to its alias, and inject WB_PASS from secure storage (same key and store password). Back up the key separately. Never commit keys, passwords or signed APKs.

```sh
bash android/build.sh release
```

Before enabling the button, host the verified release APK over HTTPS with Content-Type application/vnd.android.package-archive and Content-Disposition attachment. Set VITE_ANDROID_APK_URL to its absolute direct URL in the Mini App build environment and rebuild the client. With no URL, Android keeps the browser setup. iOS always keeps the browser setup. The code prompt stays available separately on Android. No DB migration.

## Checks

With Playwright installed, run the shared browser suite against the exact APK resources and a loopback test API.

```sh
tmp=$(mktemp -d)
unzip -q android/WarpBuilder.apk 'assets/www/*' -d "$tmp"
WB_APK_WWW="$tmp/assets/www" node tools/ui-shots/offline.cjs
```

On Android, check install, code redemption, full download, force-stop and reopen in airplane mode, roster editing, back navigation and manual sync. Cloud sharing and two-device battles need the online Mini App. Warcry syncs through Device. Use roster transfer for other systems.
