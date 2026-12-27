#!/bin/sh
# Downloads PDFium, the PDF engine of Chrome, into vendor/pdfium. Pinned by release and SHA-256.
set -eu
cd "$(dirname "$0")/.."

# Runs a tool that reports to stderr even on success, and shows that text only when it fails.
quiet() {
  log=$("$@" 2>&1) || { echo "$log" >&2; exit 1; }
}

release=chromium/8230
case "$(uname -m)" in
  arm64) arch=arm64 sha=ff40366e606f1e8fc60a1bc263794f386ec6ce0c891f714d87f2e7c38e324110 ;;
  *) echo "Blood builds macOS programs only for Apple Silicon" >&2; exit 1 ;;
esac

lib=$PWD/vendor/pdfium/lib/libpdfium.dylib
if [ -f "$lib" ] && [ "$(cat vendor/pdfium/RELEASE 2>/dev/null)" = "$release $lib" ]; then
  echo "PDFium $release is already in vendor/pdfium"
  exit 0
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --proto '=https' -o "$tmp/pdfium.tgz" \
  "https://github.com/bblanchon/pdfium-binaries/releases/download/$release/pdfium-mac-$arch.tgz"
echo "$sha  $tmp/pdfium.tgz" | shasum -a 256 -c - >/dev/null
mkdir "$tmp/pdfium"
tar -xzf "$tmp/pdfium.tgz" -C "$tmp/pdfium" lib/libpdfium.dylib LICENSE licenses

# The absolute name lets `blood run` and `blood test` find the library from their cache.
# build.sh makes the name relative again in dist/.
quiet install_name_tool -id "$lib" "$tmp/pdfium/lib/libpdfium.dylib"
quiet codesign --force --sign - "$tmp/pdfium/lib/libpdfium.dylib"

mkdir -p vendor/pdfium/lib
cp -R "$tmp/pdfium/LICENSE" "$tmp/pdfium/licenses" vendor/pdfium/
mv "$tmp/pdfium/lib/libpdfium.dylib" "$lib"
echo "$release $lib" > vendor/pdfium/RELEASE
echo "PDFium $release is in vendor/pdfium"
