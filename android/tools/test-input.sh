#!/bin/bash
# Only target a disposable emulator. Uses the two sample questions in the debug build.
set -eu
cd "$(dirname "$0")/.."
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}
bt="$sdk/build-tools/${BUILD_TOOLS:-35.0.0}"
platform="$sdk/platforms/android-35/android.jar"
work=build/input-test
mkdir -p "$work/classes" "$work/dex"
cat > "$work/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.qinleilxl.shangan.test">
    <application android:label="Shangan input tests"/>
    <instrumentation android:name=".PenTest" android:targetPackage="com.qinleilxl.shangan"/>
</manifest>
XML
javac --release 17 -encoding UTF-8 -classpath "$platform" -d "$work/classes" \
  -implicit:none -sourcepath app/src/main/java \
  app/src/androidTest/java/com/qinleilxl/shangan/HistoryGestureTest.java \
  app/src/androidTest/java/com/qinleilxl/shangan/test/*.java
jar cf "$work/classes.jar" -C "$work/classes" .
"$bt/d8" --min-api 26 --lib "$platform" --output "$work/dex" "$work/classes.jar"
"$bt/aapt2" link -I "$platform" -o "$work/test.apk" --min-sdk-version 26 --target-sdk-version 35 --manifest "$work/AndroidManifest.xml"
zip -qj "$work/test.apk" "$work/dex/classes.dex"
"$bt/apksigner" sign --ks build/debug.keystore --ks-pass pass:android --out "$work/signed.apk" "$work/test.apk"
if [[ "${1:-}" == "--build-only" ]]; then exit 0; fi
if [[ ! "${1:-}" =~ ^emulator-[0-9]+$ ]]; then echo "Pass a new API 34 tablet emulator serial"; exit 1; fi
device=("$sdk/platform-tools/adb" -s "$1")
"${device[@]}" install -r ShanganPad-debug.apk
"${device[@]}" install -r "$work/signed.apk"
"${device[@]}" shell am instrument -w com.qinleilxl.shangan.test/.PenTest | tee "$work/result.txt"
grep -q 'checks=PASS' "$work/result.txt"
