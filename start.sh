#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

(
  sleep 1.5
  if command -v open >/dev/null 2>&1; then
    open "http://127.0.0.1:8000"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "http://127.0.0.1:8000"
  fi
) &

python3 app.py
