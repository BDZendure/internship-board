#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build/modules
[ -f PortalLogins.m ] || { echo 'FAIL Missing native portal login editor'; exit 1; }
xcrun clang -DPORTAL_TEST=1 -fobjc-arc -fmodules "-fmodules-cache-path=$PWD/build/modules" -mmacosx-version-min=13.0 -Wall -Wextra -Werror -Wno-unused-parameter -Os -framework Cocoa -framework WebKit test-logins.m -o build/test-logins
./build/test-logins
