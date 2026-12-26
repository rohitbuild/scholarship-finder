"""Entry point for Scholarship Finder.

Run with:
    python app.py
"""

from backend.config import HOST, PORT
from backend.server import run_server


if __name__ == "__main__":
    run_server(host=HOST, port=PORT)
