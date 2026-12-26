# Database & Storage Notes

At runtime, `python app.py` creates `backend/data/scholarship_finder.db` automatically and seeds it idempotently from `backend/seed_data.py` and `backend/date_sync.py`.
SQLite files are intentionally excluded by `.gitignore` so user data and sessions are never committed to GitHub.
