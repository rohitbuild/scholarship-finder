"""Application configuration and lightweight .env loader (zero external dependencies)."""

from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = BASE_DIR / "backend"
FRONTEND_DIR = BASE_DIR / "frontend"
DATA_DIR = BACKEND_DIR / "data"
ENV_FILE = BASE_DIR / ".env"


def load_dotenv(path: Path = ENV_FILE) -> None:
    """Populate os.environ from a local .env file without overriding existing vars."""
    if not path.is_file():
        return
    try:
        for raw_line in path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value
    except OSError:
        pass


load_dotenv()

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8000"))
DB_PATH = Path(os.environ.get("DB_PATH", str(DATA_DIR / "scholarship_finder.db")))

# Optional live Google Search providers (see README.md for setup)
GOOGLE_API_KEY = os.environ.get("GOOGLE_API_KEY", "").strip()
GOOGLE_CSE_ID = os.environ.get("GOOGLE_CSE_ID", "").strip()
SERPAPI_KEY = os.environ.get("SERPAPI_KEY", "").strip()

# Cache TTL for live web discovery results (seconds)
SEARCH_CACHE_TTL = int(os.environ.get("SEARCH_CACHE_TTL", "3600"))
WEB_SEARCH_TIMEOUT = float(os.environ.get("WEB_SEARCH_TIMEOUT", "6.0"))
ALLOW_PUBLIC_WEB_FALLBACK = os.environ.get("ALLOW_PUBLIC_WEB_FALLBACK", "true").lower() in {
    "1",
    "true",
    "yes",
}
MAX_REQUEST_BODY_BYTES = 1_048_576  # 1 MiB
