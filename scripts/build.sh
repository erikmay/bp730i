#!/bin/sh
# Builds dist/bp730i with PDFium beside it in dist/lib. The dist folder can be moved as a whole.
set -eu
cd "$(dirname "$0")/.."

# Runs a tool that reports to stderr even on success, and shows that text only when it fails.
quiet() {
  log=$("$@" 2>&1) || { echo "$log" >&2; exit 1; }
}

sh scripts/fetch-pdfium.sh
mkdir -p dist/lib
lib=$PWD/vendor/pdfium/lib/libpdfium.dylib
blood build --release bp730i.main -o dist/bp730i
quiet install_name_tool -change "$lib" @loader_path/lib/libpdfium.dylib dist/bp730i
quiet codesign --force --sign - dist/bp730i

cp "$lib" dist/lib/libpdfium.dylib.new
quiet install_name_tool -id @loader_path/lib/libpdfium.dylib dist/lib/libpdfium.dylib.new
quiet codesign --force --sign - dist/lib/libpdfium.dylib.new
mv dist/lib/libpdfium.dylib.new dist/lib/libpdfium.dylib
cp -R vendor/pdfium/LICENSE vendor/pdfium/licenses dist/lib/
