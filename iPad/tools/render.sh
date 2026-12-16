#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export TMPDIR="${TMPDIR:-/private/tmp}"
out=/private/tmp/shangan-native
mkdir -p "$out/fixtures"
# PKDrawing stores replica state in CFPreferences. A bare CLI executable may
# have no bundle ID. Give the isolated renderer its own preferences domain.
app="$out/SheetTests.app/Contents"
mkdir -p "$app/MacOS"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.shangan.tests.sheet</string>
<key>CFBundleExecutable</key><string>SheetTests</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST
# ImageRenderer omits platform scroll containers. Project their actual child views on one static sheet.
sed -e '1,/^struct BrushShelf:/s/ScrollView {/VStack(spacing:0) {/g' -e 's/ScrollView(.horizontal, showsIndicators: false) {/HStack(spacing:0) {/g' Shangan/Workspace.swift > "$out/PrintWorkspace.swift"
swiftc -swift-version 5 -module-cache-path /private/tmp/sg-swift-cache -target arm64-apple-macosx14.0 -parse-as-library -D SNAPSHOT -o "$app/MacOS/SheetTests" $(find Shangan -name '*.swift' ! -name 'Workspace.swift' -not -path '*/.build/*') "$out/PrintWorkspace.swift" Tests/InkRendering.swift Tests/Render.swift
"$app/MacOS/SheetTests" "$out"
