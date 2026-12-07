#!/usr/bin/env bash
# PiHarbor launcher for macOS and Linux.
#   ./run.sh              start in the background and open the PiHarbor window
#   ./run.sh --console    run in this terminal (handy to see errors); Ctrl+C quits
#   ./run.sh --port 8766  any other options are passed through to PiHarbor
# The first run creates .venv and installs the dependencies (about a minute).
set -euo pipefail
cd "$(dirname "$0")"

VENV_PY=.venv/bin/python
HOME_DIR="${PIHARBOR_HOME:-$HOME/.piharbor}"

find_python() {
  for p in python3.13 python3.12 python3.11 python3.10 python3 python; do
    if command -v "$p" >/dev/null 2>&1 &&
       "$p" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' 2>/dev/null; then
      echo "$p"; return 0
    fi
  done
  return 1
}

if [ ! -x "$VENV_PY" ]; then
  echo "Setting up PiHarbor (first run only, takes a minute)..."
  if ! PY=$(find_python); then
    echo
    echo "PiHarbor needs Python 3.10 or newer."
    case "$(uname -s)" in
      Darwin) echo "Install it with:  brew install python   (or from https://www.python.org/downloads/)";;
      *)      echo "Install it with your package manager, e.g.  sudo apt install python3 python3-venv";;
    esac
    exit 1
  fi
  if ! "$PY" -m venv .venv; then
    rm -rf .venv
    echo
    echo "Couldn't create a Python environment."
    echo "On Debian/Ubuntu/Raspberry Pi OS:  sudo apt install python3-venv"
    exit 1
  fi
  if ! { "$VENV_PY" -m pip install -q --disable-pip-version-check --upgrade pip &&
         "$VENV_PY" -m pip install -q --disable-pip-version-check -e . ; }; then
    rm -rf .venv
    echo
    echo "Installing dependencies failed - see the messages above."
    exit 1
  fi
  echo "Done."
fi

if [ "${1:-}" = "--console" ]; then
  shift
  exec "$VENV_PY" -m piharbor "$@"
fi

mkdir -p "$HOME_DIR"
nohup "$VENV_PY" -m piharbor "$@" >>"$HOME_DIR/piharbor.log" 2>&1 &
echo "PiHarbor is starting in the background (log: $HOME_DIR/piharbor.log)."
echo "To quit it, use app settings > Quit PiHarbor."
