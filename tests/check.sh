#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
for source in src/*.js scripts/*.cjs helpers/*.cjs; do node --check "$source"; done
scratch="$(mktemp -d "$PWD/tests/fixture-XXXXXXXX")"
trap 'rm -rf "$scratch"' EXIT
cp tests/*-test.cjs tests/portal-source.cjs tests/answers.fixture.md tests/test_sync.py tests/test_links.py tests/test_review.py tests/test_eligibility.py tests/test_answer_inference.py "$scratch/"
PYTHONPATH="$PWD/scripts" python3 tests/preview.py "$scratch/preview"
for test in "$scratch"/*-test.cjs; do node "$test"; done
PYTHONPATH="$scratch/preview" python3 "$scratch/test_sync.py"
PYTHONPATH="$scratch/preview" python3 "$scratch/test_links.py"
PYTHONPATH="$scratch/preview" python3 "$scratch/test_review.py"
PYTHONPATH="$scratch/preview" python3 "$scratch/test_eligibility.py"
PYTHONPATH="$scratch/preview" python3 "$scratch/test_answer_inference.py"
PYTHONPATH="$PWD/scripts" python3 tests/schedule.py
if [[ $(uname -s) == Darwin ]]; then
  xcrun clang -fobjc-arc -fmodules "-fmodules-cache-path=$scratch/modules" -mmacosx-version-min=13.0 \
    -Wall -Wextra -Werror -Wno-unused-parameter -fsyntax-only macos/Internships.m
  xcrun clang -fobjc-arc -fmodules "-fmodules-cache-path=$scratch/modules" -mmacosx-version-min=13.0 \
    -Wall -Wextra -Werror -framework Foundation tests/browser-channel.m -o "$scratch/browser-channel"
  "$scratch/browser-channel"
  xcrun clang -fobjc-arc -fmodules "-fmodules-cache-path=$scratch/modules" -mmacosx-version-min=13.0 \
    -Wall -Wextra -Werror -Wno-unused-parameter -framework Cocoa -framework WebKit tests/workday-route.m -o "$scratch/workday-route"
  "$scratch/workday-route"
  xcrun clang -fobjc-arc -fmodules "-fmodules-cache-path=$scratch/modules" -mmacosx-version-min=13.0 \
    -Wall -Wextra -Werror -Wno-unused-parameter -framework Cocoa -framework WebKit tests/browser-preview.m -o "$scratch/browser-preview"
  "$scratch/browser-preview"
  xcrun clang -fobjc-arc -fmodules "-fmodules-cache-path=$scratch/modules" -mmacosx-version-min=13.0 \
    -Wall -Wextra -Werror -Wno-unused-parameter -framework Cocoa -framework WebKit tests/general-browser.m -o "$scratch/general-browser"
  "$scratch/general-browser"
  xcrun clang -fobjc-arc -fmodules "-fmodules-cache-path=$scratch/modules" -mmacosx-version-min=13.0 \
    -Wall -Wextra -Werror -Wno-unused-parameter -framework Cocoa -framework WebKit -framework UniformTypeIdentifiers \
    -framework PDFKit tests/general-agent.m -o "$scratch/general-agent"
  "$scratch/general-agent"
  xcrun clang -fobjc-arc -fmodules "-fmodules-cache-path=$scratch/modules" -mmacosx-version-min=13.0 \
    -Wall -Wextra -Werror -Wno-unused-parameter -framework Cocoa -framework WebKit -framework UniformTypeIdentifiers \
    -framework PDFKit tests/workday-native.m -o "$scratch/workday-native"
  "$scratch/workday-native" --events
  if [[ "${RUN_WEBKIT_TESTS:-0}" == 1 ]]; then "$scratch/workday-native"; fi
  xcrun clang -fobjc-arc -fmodules "-fmodules-cache-path=$scratch/modules" -mmacosx-version-min=13.0 \
    -Wall -Wextra -Werror -framework Foundation tests/agent-channel.m -o "$scratch/agent-channel"
  PYTHONPATH="$scratch/preview" python3 tests/test_agent_channel.py "$scratch/agent-channel"
fi
