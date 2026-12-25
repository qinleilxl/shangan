#!/bin/bash
# The default debug build never uses release credentials.
set -eu
cd "$(dirname "$0")/.."
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}
bt="$sdk/build-tools/${BUILD_TOOLS:-35.0.0}"
platform="$sdk/platforms/android-35/android.jar"
src=app/src/main
out=build
case "${1:-debug}" in
  debug)
    apk=ShanganPad-debug.apk
    key="$out/debug.keystore"
    password=pass:android
    mode=--debug-mode
    ;;
  release)
    apk=ShanganPad-1.2.10.apk
    key="${SHANGAN_KEYSTORE:?Set SHANGAN_KEYSTORE to an absolute path}"
    password="file:${SHANGAN_PASSWORD_FILE:?Set SHANGAN_PASSWORD_FILE to an absolute path}"
    mode=
    ;;
  *) echo "Usage: $0 [debug|release]" >&2; exit 2 ;;
esac
mkdir -p "$out"
work=$(mktemp -d "$out/apk.XXXXXX")
trap 'rm -r "$work"' EXIT
mkdir "$work/classes" "$work/dex"
node tools/bundle.mjs "$work/assets"
"$bt/aapt2" compile --dir "$src/res" -o "$work/res.zip"
sed 's/<manifest /<manifest package="com.qinleilxl.shangan" /' "$src/AndroidManifest.xml" > "$work/AndroidManifest.xml"
"$bt/aapt2" link -I "$platform" -A "$work/assets" -o "$work/app.apk" --java "$work" \
  --min-sdk-version 26 --target-sdk-version 35 --version-code 14 --version-name 1.2.10 ${mode:+"$mode"} \
  --manifest "$work/AndroidManifest.xml" "$work/res.zip"
javac --release 17 -encoding UTF-8 -classpath "$platform" -d "$work/classes" \
  "$work"/com/qinleilxl/shangan/R.java "$src"/java/com/qinleilxl/shangan/*.java
jar cf "$work/classes.jar" -C "$work/classes" .
"$bt/d8" --min-api 26 --lib "$platform" --output "$work/dex" "$work/classes.jar"
zip -qj "$work/app.apk" "$work/dex/classes.dex"
"$bt/zipalign" -f 4 "$work/app.apk" "$work/aligned.apk"
if [ -n "$mode" ] && [ ! -f "$key" ]; then
  keytool -genkeypair -keystore "$key" -alias androiddebugkey -keyalg RSA -keysize 2048 \
    -validity 10000 -dname "CN=Android Debug,O=Android,C=US" -storepass android -keypass android
fi
"$bt/apksigner" sign --ks "$key" --ks-pass "$password" --out "$work/signed.apk" "$work/aligned.apk"
"$bt/apksigner" verify "$work/signed.apk"
mv "$work/signed.apk" "$apk"
echo "$PWD/$apk"
