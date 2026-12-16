#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
out=$(mktemp -d "${TMPDIR:-/private/tmp}/shangan-ink.XXXXXX")
trap 'rm -f "$out/eraser" "$out/notebook" "$out/answers"; rmdir "$out"' EXIT
compile() {
  swiftc -swift-version 5 -parse-as-library -O -target arm64-apple-macosx14.0 \
    -module-cache-path /private/tmp/sg-swift-cache "$@"
}
src=Shangan
compile "$src"/Notebook.swift Tests/NotebookSync.swift -o "$out/notebook"
"$out/notebook"
compile "$src"/Study.swift "$src"/Models.swift "$src"/Notebook.swift "$src"/Site.swift \
  Tests/Sync.swift -o "$out/answers"
"$out/answers"
compile "$src"/Pencil.swift "$src"/InkSurface.swift "$src"/InkShape.swift "$src"/InkEraser.swift \
  "$src"/Notebook.swift "$src"/Models.swift "$src"/Site.swift Tests/Eraser.swift -o "$out/eraser"
"$out/eraser"
