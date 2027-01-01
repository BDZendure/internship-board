#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! "${1:-}" =~ ^[0-9a-f]{24}$ ]]; then
  echo 'Use python3 scripts/build.py --mac from the repository root.' >&2
  exit 2
fi
base="$PWD/build"
stage="$(mktemp -d /private/tmp/internships-build.XXXXXXXX)"
trap 'rm -rf "$stage"' EXIT
target="$stage/Internships.app"
mkdir -p "$base"/{Internships.iconset,modules} "$target/Contents"/{MacOS,Resources}
flags=(-fobjc-arc -fmodules "-fmodules-cache-path=$base/modules" -mmacosx-version-min=13.0 -Wall -Wextra -Werror -Wno-unused-parameter -Os -framework Cocoa)
if [[ ! -f "$base/Internships.icns" || Icon.m -nt "$base/Internships.icns" ]]; then
  xcrun clang "${flags[@]}" Icon.m -o "$base/makeicon"
  "$base/makeicon" "$base/Internships.iconset"
fi
python3 icons.py
cp "$base/Internships.icns" "$target/Contents/Resources/"
cp Info.plist "$target/Contents/Info.plist"
cp Jobright.js "$target/Contents/Resources/"
for entry in WorkdayLogin.js AttachResume.js; do
  cat Verification.js "$entry" > "$target/Contents/Resources/$entry"
done
cat Verification.js DisabilityIdentity.js PortalAgent.js > "$target/Contents/Resources/PortalAgentV2.js"
for entry in PortalStep.js WorkdayProfile.js; do
  cat Verification.js DisabilityIdentity.js "$entry" > "$target/Contents/Resources/$entry"
done
plutil -replace BoardPath -string "$(cd ../outputs && pwd)/Internships.html" "$target/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string "local.internships.Board-$1" "$target/Contents/Info.plist"
plutil -lint "$target/Contents/Info.plist"
xcrun clang "${flags[@]}" -framework WebKit -framework UniformTypeIdentifiers -framework PDFKit Internships.m -o "$target/Contents/MacOS/Internships"
codesign --force --sign - --options runtime --timestamp=none "$target"
codesign --verify --strict --verbose=2 "$target"
ditto "$target" "$PWD/../outputs/Internships.app"
codesign --verify --verbose=2 "$PWD/../outputs/Internships.app"
