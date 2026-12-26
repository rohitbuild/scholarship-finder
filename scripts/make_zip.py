"""Create a clean, GitHub-ready ZIP archive of Scholarship Finder."""

from __future__ import annotations

import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_ZIP = ROOT.parent / "scholarship-finder-github.zip"

EXCLUDE_DIRS = {"__pycache__", ".git", ".venv", "venv", "data", ".idea", ".vscode"}
EXCLUDE_EXTS = {".pyc", ".pyo", ".db", ".db-wal", ".db-shm", ".zip"}
EXCLUDE_FILES = {".env", ".DS_Store", "Thumbs.db", "desktop.ini"}


def build_zip(out_path: Path = OUT_ZIP) -> Path:
    count = 0
    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(ROOT.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(ROOT)
            if any(part in EXCLUDE_DIRS for part in rel.parts):
                continue
            if path.name in EXCLUDE_FILES or path.suffix.lower() in EXCLUDE_EXTS:
                continue
            arcname = str(Path("scholarship-finder") / rel).replace("\\", "/")
            zf.write(path, arcname)
            count += 1
    print(f"Created {out_path} ({count} files, {out_path.stat().st_size:,} bytes)")
    return out_path


if __name__ == "__main__":
    build_zip()
