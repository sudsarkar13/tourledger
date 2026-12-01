#!/usr/bin/env bash
# Builds TourLedger for one platform from this machine.
#
#   scripts/build.sh            the desktop system this is run on
#   scripts/build.sh android    APK for testing (needs the Android SDK and NDK)
#   scripts/build.sh android --target aarch64    only for 64-bit phones, faster
#   scripts/build.sh android-release --target aarch64 armv7    for publishing;
#                               then sign it with scripts/sign-android.sh
#
# Windows, Linux and FreeBSD builds run on those systems or in CI
# (.github/workflows/build.yml). Nothing is uploaded or published.
set -euo pipefail
cd "$(dirname "$0")/.."

tauri=ui/node_modules/.bin/tauri
pnpm --dir ui install --frozen-lockfile

case "${1:-desktop}" in
  desktop)
    case "$(uname -s)" in
      Darwin)
        "$tauri" build --bundles app,dmg
        app=target/release/bundle/macos/TourLedger.app
        # A bundle that fails this installs but may not open or be listed.
        codesign --verify --deep --strict "$app"
        # Building registers copies of the app with macOS under the same ID as
        # the installed one. Remove them so only /Applications is listed.
        lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
        "$lsregister" -u "$PWD/$app" 2>/dev/null || true
        { "$lsregister" -dump | sed -nE 's|^path: +(/Volumes/dmg\.[^/]+/TourLedger\.app).*|\1|p' | sort -u |
          while read -r stale; do "$lsregister" -u "$stale" || true; done; } 2>/dev/null
        echo "Built: $PWD/target/release/bundle/dmg"
        ;;
      Linux) "$tauri" build --bundles deb,appimage ;;
      FreeBSD) "$tauri" build --no-bundle ;;
      MINGW* | MSYS* | CYGWIN*) "$tauri" build --bundles nsis ;;
      *) echo "No build recipe for $(uname -s)." >&2; exit 1 ;;
    esac
    ;;
  android | android-release)
    : "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK folder}"
    # The newest installed NDK, unless one is already chosen.
    NDK_HOME="${NDK_HOME:-$ANDROID_HOME/ndk/$(ls "$ANDROID_HOME/ndk" | sort -V | tail -1)}"
    [ -d "$NDK_HOME/toolchains" ] || { echo "No Android NDK found. Install one in Android Studio's SDK Manager." >&2; exit 1; }
    export NDK_HOME
    [ -d src-tauri/gen/android ] || "$tauri" android init --ci
    "$tauri" icon src-tauri/icons/icon.svg -o src-tauri/icons
    # No cloud backup: it would copy this device's sync key and the ledger.
    manifest=src-tauri/gen/android/app/src/main/AndroidManifest.xml
    if ! grep -q 'android:allowBackup="false"' "$manifest"; then
      sed -i.bak 's/<application/<application android:allowBackup="false"/' "$manifest" && rm "$manifest.bak"
    fi
    # The generated Gradle task runs "node tauri" from src-tauri, which only
    # works for a project with the CLI at its root. Point it at the one in ui/.
    task=$(find src-tauri/gen/android/buildSrc -name BuildTask.kt)
    cli=../ui/node_modules/@tauri-apps/cli/tauri.js
    if ! grep -q "$cli" "$task"; then
      sed -i.bak "s|listOf(\"tauri\", \"android\"|listOf(\"$cli\", \"android\"|" "$task" && rm "$task.bak"
      grep -q "$cli" "$task" || { echo "Could not point Gradle at the Tauri CLI." >&2; exit 1; }
    fi
    # Android hides other apps unless asked about: without this "Take photo"
    # finds no camera and silently opens the photo picker instead.
    if ! grep -q 'android.media.action.IMAGE_CAPTURE' "$manifest"; then
      sed -i.bak 's|<application |<queries><intent><action android:name="android.media.action.IMAGE_CAPTURE" /></intent></queries>\
    <application |' "$manifest" && rm "$manifest.bak"
      grep -q 'android.media.action.IMAGE_CAPTURE' "$manifest" || { echo "Could not add the camera query." >&2; exit 1; }
    fi
    # Sync on the same Wi-Fi: Android 17 asks before an app may use the local
    # network, and multicast (how devices find each other) needs its own entry.
    # Updates: asking to install, installing itself without asking again, and
    # knowing whether the connection is metered.
    for permission in ACCESS_LOCAL_NETWORK CHANGE_WIFI_MULTICAST_STATE \
      REQUEST_INSTALL_PACKAGES UPDATE_PACKAGES_WITHOUT_USER_ACTION ACCESS_NETWORK_STATE; do
      if ! grep -q "android.permission.$permission" "$manifest"; then
        sed -i.bak "s|<uses-permission android:name=\"android.permission.INTERNET\" />|&\\
    <uses-permission android:name=\"android.permission.$permission\" />|" "$manifest" && rm "$manifest.bak"
        grep -q "android.permission.$permission" "$manifest" || { echo "Could not add $permission." >&2; exit 1; }
      fi
    done
    # An update drops scheduled reminders, as a restart does. Set them again
    # without waiting for the app to be opened.
    #
    # The plugin also lets this receiver run before the phone is unlocked. The
    # app would then be started without the Android part that launches its Rust
    # side, and would open as a blank screen until force-stopped. So: only after
    # unlocking (BOOT_COMPLETED), which still restores the reminders.
    if ! grep -q 'tools:replace="android:directBootAware"' "$manifest"; then
      if ! grep -q 'xmlns:tools=' "$manifest"; then
        sed -i.bak 's|<manifest |<manifest xmlns:tools="http://schemas.android.com/tools" |' "$manifest" && rm "$manifest.bak"
      fi
      # Replaces the line an earlier build added.
      sed -i.bak '/LocalNotificationRestoreReceiver/d' "$manifest" && rm "$manifest.bak"
      sed -i.bak 's|</application>|<receiver android:name="app.tauri.notification.LocalNotificationRestoreReceiver" android:exported="false" android:directBootAware="false" tools:replace="android:directBootAware"><intent-filter><action android:name="android.intent.action.MY_PACKAGE_REPLACED" /></intent-filter></receiver>\
    </application>|' "$manifest" && rm "$manifest.bak"
      grep -q 'tools:replace="android:directBootAware"' "$manifest" || { echo "Could not set up the reminder receiver." >&2; exit 1; }
      grep -q 'xmlns:tools=' "$manifest" || { echo "Could not add the manifest tools namespace." >&2; exit 1; }
    fi
    # Keeps the page clear of the system bars and the keyboard, and asks for
    # local network access when the page needs it.
    cp src-tauri/android/MainActivity.kt src-tauri/android/Updater.kt \
      src-tauri/gen/android/app/src/main/java/app/tourledger/
    # What the release build's code shrinker must not remove.
    cp src-tauri/android/proguard-tourledger.pro src-tauri/gen/android/app/
    # Extra arguments go to Tauri, for example: --target aarch64
    if [ "$1" = android ]; then
      "$tauri" android build --debug --apk "${@:2}"
    else
      # This APK is published, so keep this machine's folders (and with them the
      # user name) out of the compiled code. For rustc the last match wins.
      export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$HOME=home --remap-path-prefix=$HOME/.cargo=cargo --remap-path-prefix=$PWD=tourledger"
      export CFLAGS="${CFLAGS:-} -ffile-prefix-map=$HOME=home -ffile-prefix-map=$HOME/.cargo=cargo -ffile-prefix-map=$PWD=tourledger"
      # Unsigned; scripts/sign-android.sh signs it with your key.
      "$tauri" android build --apk "${@:2}"
      # Check rather than trust: refuse an APK that still names the home folder.
      apk=src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk
      # grep reads to the end (-c, not -q): stopping early would kill unzip, and
      # under pipefail that reads as "not found".
      if [ "$(unzip -p "$apk" 'lib/*' 'classes*.dex' | grep -caF "$HOME")" != 0 ]; then
        echo "The APK still contains $HOME. Do not publish it." >&2
        exit 1
      fi
      # 0.1.6 shipped without the app's own library for 32-bit phones, while other
      # libraries in that folder made it look complete. So look for ours by name,
      # for every processor asked for.
      wanted=
      for arg in "${@:2}"; do
        case "$arg" in
          aarch64) wanted="$wanted arm64-v8a" ;;
          armv7) wanted="$wanted armeabi-v7a" ;;
          i686) wanted="$wanted x86" ;;
          x86_64) wanted="$wanted x86_64" ;;
        esac
      done
      list=$(unzip -l "$apk")
      # Without --target, all four are built.
      for abi in ${wanted:-arm64-v8a armeabi-v7a x86 x86_64}; do
        if ! grep -qF "lib/$abi/libtourledger_lib.so" <<<"$list"; then
          echo "The APK has no app library for $abi, so it would not open there. Do not publish it." >&2
          exit 1
        fi
      done
      aapt2="$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)/aapt2"
      # Passes only if the reminder receiver is seen to be "false" and nothing but
      # a service says "true", so output that cannot be read fails too.
      safe=$("$aapt2" dump xmltree --file AndroidManifest.xml "$apk" | awk '
        /E: / { tag = $2; reminder = 0 }
        /:name\(0x01010003\)=.*LocalNotificationRestoreReceiver/ { if (tag == "receiver") reminder = 1 }
        /:directBootAware\(/ {
          if (reminder && /=false/) ok = 1
          if (!/=false/ && tag != "service") bad = 1
        }
        END { print (ok && !bad) ? "yes" : "no" }')
      if [ "$safe" != yes ]; then
        echo "The APK may start before the phone is unlocked, which leaves a blank screen. Do not publish it." >&2
        exit 1
      fi
    fi
    ;;
  *)
    echo "Usage: scripts/build.sh [desktop|android|android-release]" >&2
    exit 1
    ;;
esac
