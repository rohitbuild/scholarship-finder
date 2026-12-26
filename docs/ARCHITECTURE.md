# Architecture Overview

```
Browser (SPA: HTML/CSS 3D/Vanilla JS + Canvas fx3d.js)
        │  REST JSON API (fetch, X-Client-Id / Bearer Token)
        ▼
Python ThreadingHTTPServer (backend/server.py)
   ├── matcher.py       (Eligibility rules & explainable scoring)
   ├── discovery.py     (Google CSE / SerpAPI / DuckDuckGo + query packs)
   ├── date_sync.py     (Official 2026-27 dates & live HTML date extractor)
   ├── auth.py          (Salted scrypt accounts & hashed session tokens)
   └── db.py            (SQLite WAL mode: scholarships, portals, users,
                         sessions, student_profiles, bookmarks,
                         match_logs, web_search_logs, active_visitors)
```

Everything runs using only the Python standard library — zero mandatory `pip install` steps.
