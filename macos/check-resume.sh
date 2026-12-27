#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build/modules
xcrun clang -fobjc-arc -fmodules "-fmodules-cache-path=$PWD/build/modules" \
  -mmacosx-version-min=13.0 -Wall -Wextra -Werror -Wno-unused-function -Os \
  -framework Cocoa -framework UniformTypeIdentifiers test-resume.m -o build/test-resume
./build/test-resume
