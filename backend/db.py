"""SQLite database schema, connection management, and initialization helpers."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

from backend.config import DB_PATH

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS scholarships (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    provider TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('central', 'state', 'private', 'international')),
    country TEXT NOT NULL,
    states_json TEXT NOT NULL,            -- JSON array of state names or ["All"]
    study_scope TEXT NOT NULL DEFAULT 'domestic', -- 'domestic', 'abroad', 'both'
    levels_json TEXT NOT NULL,            -- JSON array of level codes
    streams_json TEXT NOT NULL,           -- JSON array of stream codes or ["Any"]
    categories_json TEXT NOT NULL,        -- JSON array of category codes or ["All"]
    minority_groups_json TEXT NOT NULL DEFAULT '[]', -- optional specific religions
    genders_json TEXT NOT NULL,           -- JSON array: ["All"] or ["Female"], etc.
    income_max_inr REAL,                  -- NULL means no strict income cap
    income_max_usd REAL,                  -- optional USD equivalent cap
    min_percentage REAL,                  -- NULL means no fixed cutoff
    special_tags_json TEXT NOT NULL DEFAULT '[]', -- ['pwd','single_parent','orphan','rural','first_gen','govt_school','sports','premier_institute']
    award_amount TEXT NOT NULL,
    deadline_window TEXT NOT NULL,
    apply_start_date TEXT NOT NULL DEFAULT '',
    apply_end_date TEXT NOT NULL DEFAULT '',
    dates_source TEXT NOT NULL DEFAULT '',
    dates_checked_at TEXT NOT NULL DEFAULT '',
    official_url TEXT NOT NULL,
    portal_name TEXT NOT NULL,
    description TEXT NOT NULL,
    eligibility_summary_json TEXT NOT NULL, -- human-readable bullet points
    documents_json TEXT NOT NULL,           -- required documents array
    source_status TEXT NOT NULL DEFAULT 'verified', -- 'verified' or 'community'
    is_featured INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_scholarships_type ON scholarships(type);
CREATE INDEX IF NOT EXISTS idx_scholarships_country ON scholarships(country);
CREATE INDEX IF NOT EXISTS idx_scholarships_status ON scholarships(source_status);

CREATE TABLE IF NOT EXISTS portals (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    region_type TEXT NOT NULL CHECK (region_type IN ('central', 'state', 'private', 'international')),
    country TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'All',
    url TEXT NOT NULL,
    secondary_url TEXT,
    secondary_label TEXT,
    description TEXT NOT NULL,
    managed_by TEXT NOT NULL,
    schemes_note TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_portals_country_state ON portals(country, state);
CREATE INDEX IF NOT EXISTS idx_portals_region_type ON portals(region_type);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    phone TEXT NOT NULL DEFAULT '',
    preferred_state TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'student',
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    last_login_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS student_profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_key TEXT NOT NULL,              -- 'user:<id>' or 'client:<uuid>'
    label TEXT NOT NULL,
    profile_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_profiles_owner ON student_profiles(owner_key);

CREATE TABLE IF NOT EXISTS bookmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_key TEXT NOT NULL,
    item_kind TEXT NOT NULL CHECK (item_kind IN ('scholarship', 'web')),
    item_key TEXT NOT NULL,               -- scholarship.id or normalized URL
    title TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'private',
    award_amount TEXT NOT NULL DEFAULT '',
    deadline_window TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(owner_key, item_key)
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_owner ON bookmarks(owner_key);

CREATE TABLE IF NOT EXISTS search_cache (
    cache_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_ts REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS match_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_key TEXT NOT NULL,
    country TEXT,
    state TEXT,
    level TEXT,
    category TEXT,
    results_count INTEGER NOT NULL DEFAULT 0,
    profile_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS web_search_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_key TEXT NOT NULL,
    query TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT '',
    results_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_match_logs_owner ON match_logs(owner_key);
CREATE INDEX IF NOT EXISTS idx_web_logs_owner ON web_search_logs(owner_key);

CREATE TABLE IF NOT EXISTS active_visitors (
    owner_key TEXT PRIMARY KEY,
    first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_page TEXT NOT NULL DEFAULT 'home',
    country TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_visitors_last_seen ON active_visitors(last_seen_at);
"""


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    target = Path(db_path or DB_PATH)
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def _derive_apply_dates(window: str, explicit_start: str = "", explicit_end: str = "") -> tuple[str, str]:
    """Derive clear Starting & Last Date labels from explicit dates or typical annual cycle text."""
    if explicit_start or explicit_end:
        return (explicit_start.strip() or "Check official portal", explicit_end.strip() or "Check official portal")
    text = (window or "").strip()
    low = text.lower()
    if "rolling" in low or "year-round" in low:
        return ("Open year-round", "Varies by scheme (check portal)")
    if "twice yearly" in low:
        return ("Spring & Autumn (Jan / Jul)", "Mar / Sep (verify exact date)")
    if "june & december" in low:
        return ("Mar / Sep (Exam reg.)", "Apr / Oct (verify exact date)")
    if "annual calls" in low or "check " in low:
        return ("Annual notification", "Check official portal")

    import re
    m = re.search(r"([A-Z][a-z]{2})\s*[–\-—to]+\s*([A-Z][a-z]{2})", text)
    if m:
        start_m, end_m = m.group(1), m.group(2)
        return (f"Typically {start_m} (Annual)", f"Typically {end_m} (verify exact date)")
    return ("Check official portal", text or "Check official portal")


def _ensure_scholarship_columns(conn: sqlite3.Connection) -> None:
    """Safely migrate existing SQLite DBs to include apply_start_date & apply_end_date."""
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(scholarships)").fetchall()}
    if "apply_start_date" not in cols:
        conn.execute("ALTER TABLE scholarships ADD COLUMN apply_start_date TEXT NOT NULL DEFAULT ''")
    if "apply_end_date" not in cols:
        conn.execute("ALTER TABLE scholarships ADD COLUMN apply_end_date TEXT NOT NULL DEFAULT ''")
    if "dates_source" not in cols:
        conn.execute("ALTER TABLE scholarships ADD COLUMN dates_source TEXT NOT NULL DEFAULT ''")
    if "dates_checked_at" not in cols:
        conn.execute("ALTER TABLE scholarships ADD COLUMN dates_checked_at TEXT NOT NULL DEFAULT ''")

    ucols = {r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
    if "phone" not in ucols:
        conn.execute("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''")
    if "preferred_state" not in ucols:
        conn.execute("ALTER TABLE users ADD COLUMN preferred_state TEXT NOT NULL DEFAULT ''")
    if "role" not in ucols:
        conn.execute("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'student'")
    if "last_login_at" not in ucols:
        conn.execute("ALTER TABLE users ADD COLUMN last_login_at TEXT")
    if "updated_at" not in ucols:
        conn.execute("ALTER TABLE users ADD COLUMN updated_at TEXT NOT NULL DEFAULT (datetime('now'))")

    mcols = {r["name"] for r in conn.execute("PRAGMA table_info(match_logs)").fetchall()}
    if "profile_json" not in mcols:
        conn.execute("ALTER TABLE match_logs ADD COLUMN profile_json TEXT NOT NULL DEFAULT '{}'")
    conn.commit()


def init_db(db_path: Path | None = None, seed: bool = True) -> Path:
    target = Path(db_path or DB_PATH)
    conn = get_connection(target)
    try:
        conn.executescript(SCHEMA_SQL)
        _ensure_scholarship_columns(conn)
        conn.commit()
        if seed:
            from backend.seed_data import PORTALS, SCHOLARSHIPS

            seed_database(conn, SCHOLARSHIPS, PORTALS)
    finally:
        conn.close()
    return target


def seed_database(
    conn: sqlite3.Connection,
    scholarships: list[dict[str, Any]],
    portals: list[dict[str, Any]],
) -> None:
    """Idempotently upsert verified seed scholarships and official portals."""
    from backend.date_sync import OFFICIAL_DATES

    scholarship_sql = """
        INSERT INTO scholarships (
            id, title, provider, type, country, states_json, study_scope,
            levels_json, streams_json, categories_json, minority_groups_json,
            genders_json, income_max_inr, income_max_usd, min_percentage,
            special_tags_json, award_amount, deadline_window, apply_start_date,
            apply_end_date, dates_source, dates_checked_at, official_url, portal_name, description,
            eligibility_summary_json, documents_json, source_status, is_featured
        ) VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?
        )
        ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            provider = excluded.provider,
            type = excluded.type,
            country = excluded.country,
            states_json = excluded.states_json,
            study_scope = excluded.study_scope,
            levels_json = excluded.levels_json,
            streams_json = excluded.streams_json,
            categories_json = excluded.categories_json,
            minority_groups_json = excluded.minority_groups_json,
            genders_json = excluded.genders_json,
            income_max_inr = excluded.income_max_inr,
            income_max_usd = excluded.income_max_usd,
            min_percentage = excluded.min_percentage,
            special_tags_json = excluded.special_tags_json,
            award_amount = excluded.award_amount,
            deadline_window = excluded.deadline_window,
            apply_start_date = CASE WHEN scholarships.dates_source LIKE 'Live fetched%' THEN scholarships.apply_start_date ELSE excluded.apply_start_date END,
            apply_end_date = CASE WHEN scholarships.dates_source LIKE 'Live fetched%' THEN scholarships.apply_end_date ELSE excluded.apply_end_date END,
            dates_source = CASE WHEN scholarships.dates_source LIKE 'Live fetched%' THEN scholarships.dates_source ELSE excluded.dates_source END,
            dates_checked_at = CASE WHEN scholarships.dates_source LIKE 'Live fetched%' THEN scholarships.dates_checked_at ELSE excluded.dates_checked_at END,
            official_url = excluded.official_url,
            portal_name = excluded.portal_name,
            description = excluded.description,
            eligibility_summary_json = excluded.eligibility_summary_json,
            documents_json = excluded.documents_json,
            is_featured = excluded.is_featured,
            updated_at = datetime('now')
        WHERE scholarships.source_status = 'verified'
    """
    for item in scholarships:
        official_entry = OFFICIAL_DATES.get(item["id"])
        if official_entry:
            start_dt, end_dt, d_source = official_entry
            checked_at = "2026-12-24"
        else:
            start_dt, end_dt = _derive_apply_dates(
                item["deadline_window"],
                item.get("apply_start_date", ""),
                item.get("apply_end_date", ""),
            )
            d_source = "Annual cycle — verify on official portal"
            checked_at = ""
        conn.execute(
            scholarship_sql,
            (
                item["id"],
                item["title"],
                item["provider"],
                item["type"],
                item["country"],
                json.dumps(item["states"]),
                item.get("study_scope", "domestic"),
                json.dumps(item["levels"]),
                json.dumps(item.get("streams", ["Any"])),
                json.dumps(item.get("categories", ["All"])),
                json.dumps(item.get("minority_groups", [])),
                json.dumps(item.get("genders", ["All"])),
                item.get("income_max_inr"),
                item.get("income_max_usd"),
                item.get("min_percentage"),
                json.dumps(item.get("special_tags", [])),
                item["award_amount"],
                item["deadline_window"],
                start_dt,
                end_dt,
                d_source,
                checked_at,
                item["official_url"],
                item["portal_name"],
                item["description"],
                json.dumps(item["eligibility_summary"]),
                json.dumps(item["documents"]),
                1 if item.get("is_featured") else 0,
            ),
        )

    portal_sql = """
        INSERT INTO portals (
            id, name, region_type, country, state, url, secondary_url,
            secondary_label, description, managed_by, schemes_note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            region_type = excluded.region_type,
            country = excluded.country,
            state = excluded.state,
            url = excluded.url,
            secondary_url = excluded.secondary_url,
            secondary_label = excluded.secondary_label,
            description = excluded.description,
            managed_by = excluded.managed_by,
            schemes_note = excluded.schemes_note
    """
    for p in portals:
        conn.execute(
            portal_sql,
            (
                p["id"],
                p["name"],
                p["region_type"],
                p["country"],
                p.get("state", "All"),
                p["url"],
                p.get("secondary_url"),
                p.get("secondary_label"),
                p["description"],
                p["managed_by"],
                p.get("schemes_note", ""),
            ),
        )
    conn.commit()


def deserialize_scholarship(row: sqlite3.Row) -> dict[str, Any]:
    from backend.date_sync import compute_deadline_status

    keys = set(row.keys())
    raw_start = row["apply_start_date"] if "apply_start_date" in keys else ""
    raw_end = row["apply_end_date"] if "apply_end_date" in keys else ""
    d_source = row["dates_source"] if "dates_source" in keys else ""
    d_checked = row["dates_checked_at"] if "dates_checked_at" in keys else ""
    start_dt, end_dt = _derive_apply_dates(row["deadline_window"], raw_start, raw_end)
    d_status = compute_deadline_status(end_dt)
    return {
        "id": row["id"],
        "title": row["title"],
        "provider": row["provider"],
        "type": row["type"],
        "country": row["country"],
        "states": json.loads(row["states_json"]),
        "study_scope": row["study_scope"],
        "levels": json.loads(row["levels_json"]),
        "streams": json.loads(row["streams_json"]),
        "categories": json.loads(row["categories_json"]),
        "minority_groups": json.loads(row["minority_groups_json"]),
        "genders": json.loads(row["genders_json"]),
        "income_max_inr": row["income_max_inr"],
        "income_max_usd": row["income_max_usd"],
        "min_percentage": row["min_percentage"],
        "special_tags": json.loads(row["special_tags_json"]),
        "award_amount": row["award_amount"],
        "deadline_window": row["deadline_window"],
        "apply_start_date": start_dt,
        "apply_end_date": end_dt,
        "dates_source": d_source,
        "dates_checked_at": d_checked,
        "deadline_status": d_status,
        "official_url": row["official_url"],
        "portal_name": row["portal_name"],
        "description": row["description"],
        "eligibility_summary": json.loads(row["eligibility_summary_json"]),
        "documents": json.loads(row["documents_json"]),
        "source_status": row["source_status"],
        "is_featured": bool(row["is_featured"]),
    }


def deserialize_portal(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "region_type": row["region_type"],
        "country": row["country"],
        "state": row["state"],
        "url": row["url"],
        "secondary_url": row["secondary_url"],
        "secondary_label": row["secondary_label"],
        "description": row["description"],
        "managed_by": row["managed_by"],
        "schemes_note": row["schemes_note"],
    }
