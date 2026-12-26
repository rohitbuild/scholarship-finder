# Backend Module Guide

- `config.py` — Lightweight `.env` loader & runtime config
- `db.py` — SQLite WAL schema, auto-migrations, idempotent seeding
- `seed_data.py` — 105 verified scholarships & 58 official portals
- `matcher.py` — Rule-by-rule eligibility scoring & NSP checks
- `date_sync.py` — Verified 2026–27 dates + live HTML date extractor
- `discovery.py` — Google CSE / SerpAPI / DuckDuckGo discovery + smart packs
- `auth.py` — Salted `scrypt` auth, sessions, profile & password updates
- `server.py` — Multi-threaded REST API + static SPA server
