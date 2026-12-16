#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
swiftc -swift-version 5 -module-cache-path /private/tmp/sg-swift-cache -target arm64-apple-macosx14.0 -parse-as-library -typecheck $(find Shangan -name '*.swift' -not -path '*/.build/*')
