#!/usr/bin/env bash
# macOS / Linux launcher. First run creates .venv and installs dependencies.
set -e
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  echo "Setting up PiHarbor (first run only)..."
  python3 -m venv .venv
  .venv/bin/pip install -q --disable-pip-version-check --upgrade pip
  .venv/bin/pip install -q --disable-pip-version-check -e .
fi
exec .venv/bin/python -m piharbor "$@"
