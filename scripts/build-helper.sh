#!/bin/sh
# build-helper.sh: builds the universal Touch ID helper (arm64 + x86_64), ad-hoc signed. macOS only.
set -eu

if [ "$(uname -s)" != "Darwin" ]; then
	echo "build:helper needs macOS (swiftc, lipo, codesign)." >&2
	exit 1
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
source="$root/helper/dotgen-auth.swift"
out="$root/helper/bin"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir -p "$out"
swiftc -O -suppress-warnings -target arm64-apple-macos11 "$source" -o "$work/arm64"
swiftc -O -suppress-warnings -target x86_64-apple-macos11 "$source" -o "$work/x86_64"
lipo -create "$work/arm64" "$work/x86_64" -output "$out/dotgen-auth"
codesign --force --sign - "$out/dotgen-auth"
chmod 755 "$out/dotgen-auth"
lipo -archs "$out/dotgen-auth"
