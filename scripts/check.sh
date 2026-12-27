#!/bin/sh
# Type check, lint, README table check and tests.
set -eu
cd "$(dirname "$0")/.."

sh scripts/fetch-pdfium.sh
blood check
blood lint
blood run bp730i.command_table.main -- --check
blood test
