#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
for source in src/*.js scripts/*.cjs helpers/*.cjs; do node --check "$source"; done
scratch="$(mktemp -d "$PWD/tests/fixture-XXXXXXXX")"
trap 'rm -rf "$scratch"' EXIT
cp tests/*-test.cjs tests/answers.fixture.md tests/test_sync.py tests/test_links.py tests/test_review.py tests/test_eligibility.py tests/test_answer_inference.py "$scratch/"
PYTHONPATH="$PWD/scripts" python3 tests/preview.py "$scratch/preview"
for test in "$scratch"/*-test.cjs; do node "$test"; done
PYTHONPATH="$scratch/preview" python3 "$scratch/test_sync.py"
PYTHONPATH="$scratch/preview" python3 "$scratch/test_links.py"
PYTHONPATH="$scratch/preview" python3 "$scratch/test_review.py"
PYTHONPATH="$scratch/preview" python3 "$scratch/test_eligibility.py"
PYTHONPATH="$scratch/preview" python3 "$scratch/test_answer_inference.py"
PYTHONPATH="$PWD/scripts" python3 tests/schedule.py
