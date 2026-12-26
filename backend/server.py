"""Multi-threaded REST API + static frontend HTTP server (zero external dependencies)."""

from __future__ import annotations

import json
import mimetypes
import re
import sqlite3
import threading
import time
import urllib.parse
import uuid
from collections import defaultdict, deque
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from backend.auth import (
    change_user_password,
    create_user,
    login_user,
    resolve_owner,
    revoke_session,
    update_user_profile,
)
from backend.config import (
    FRONTEND_DIR,
    GOOGLE_API_KEY,
    GOOGLE_CSE_ID,
    HOST,
    MAX_REQUEST_BODY_BYTES,
    PORT,
    SERPAPI_KEY,
)
from backend.db import deserialize_portal, deserialize_scholarship, get_connection, init_db
from backend.discovery import discover_scholarships
from backend.matcher import CATEGORY_LABELS, LEVEL_LABELS, STREAM_LABELS, match_scholarships
from backend.seed_data import COUNTRIES_AND_STATES

# Simple in-memory sliding-window rate limiter for discovery & auth endpoints
_RATE_LOCK = threading.Lock()
_RATE_BUCKETS: dict[str, deque[float]] = defaultdict(deque)

VALID_TYPES = {"central", "state", "private", "international"}
SAFE_URL_RE = re.compile(r"^https?://[^\s/$.?#].[^\s]*$", re.IGNORECASE)
SAFE_SLUG_RE = re.compile(r"[^a-z0-9]+")

# Ensure predictable MIME types on Windows where registry mappings can be missing
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/json", ".json")


def _rate_limited(bucket_key: str, limit: int = 30, window_seconds: float = 60.0) -> bool:
    now = time.monotonic()
    with _RATE_LOCK:
        dq = _RATE_BUCKETS[bucket_key]
        while dq and now - dq[0] > window_seconds:
            dq.popleft()
        if len(dq) >= limit:
            return True
        dq.append(now)
        return False


def _validate_url(url: str) -> str:
    clean = (url or "").strip()
    if not clean or not SAFE_URL_RE.match(clean):
        raise ValueError("Please provide a valid URL starting with http:// or https://")
    return clean[:500]


def _slugify(text: str) -> str:
    slug = SAFE_SLUG_RE.sub("-", text.lower()).strip("-")
    return slug[:40] or "scheme"


def _mask_email(email: str) -> str:
    if "@" not in email:
        return "***"
    local, domain = email.split("@", 1)
    if len(local) <= 2:
        return f"{local[0]}***@{domain}"
    return f"{local[:2]}***@{domain}"


def _touch_visitor(
    conn: sqlite3.Connection,
    owner_key: str,
    page: str = "",
    country: str = "",
    state: str = "",
) -> None:
    if not owner_key or owner_key == "client:anonymous":
        return
    conn.execute(
        """
        INSERT INTO active_visitors (owner_key, last_seen_at, last_page, country, state)
        VALUES (?, datetime('now'), ?, ?, ?)
        ON CONFLICT(owner_key) DO UPDATE SET
            last_seen_at = datetime('now'),
            last_page = CASE WHEN excluded.last_page != '' THEN excluded.last_page ELSE active_visitors.last_page END,
            country = CASE WHEN excluded.country != '' THEN excluded.country ELSE active_visitors.country END,
            state = CASE WHEN excluded.state != '' THEN excluded.state ELSE active_visitors.state END
        """,
        (owner_key[:120], page[:40], country[:60], state[:60]),
    )
    conn.commit()


def _compute_analytics(conn: sqlite3.Connection) -> dict[str, Any]:
    active_now = conn.execute(
        "SELECT COUNT(*) AS c FROM active_visitors WHERE last_seen_at >= datetime('now', '-15 minutes')"
    ).fetchone()["c"]
    active_24h = conn.execute(
        "SELECT COUNT(*) AS c FROM active_visitors WHERE last_seen_at >= datetime('now', '-24 hours')"
    ).fetchone()["c"]
    total_visitors = conn.execute("SELECT COUNT(*) AS c FROM active_visitors").fetchone()["c"]
    total_users = conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
    total_profiles = conn.execute("SELECT COUNT(*) AS c FROM student_profiles").fetchone()["c"]
    total_bookmarks = conn.execute("SELECT COUNT(*) AS c FROM bookmarks").fetchone()["c"]
    total_matches = conn.execute("SELECT COUNT(*) AS c FROM match_logs").fetchone()["c"]
    total_web_searches = conn.execute("SELECT COUNT(*) AS c FROM web_search_logs").fetchone()["c"]
    total_scholarships = conn.execute("SELECT COUNT(*) AS c FROM scholarships").fetchone()["c"]
    community_added = conn.execute(
        "SELECT COUNT(*) AS c FROM scholarships WHERE source_status = 'community'"
    ).fetchone()["c"]
    total_portals = conn.execute("SELECT COUNT(*) AS c FROM portals").fetchone()["c"]

    top_states = [
        {"label": r["state"] or "All States", "count": r["c"]}
        for r in conn.execute(
            "SELECT state, COUNT(*) AS c FROM match_logs WHERE state IS NOT NULL AND state != '' GROUP BY state ORDER BY c DESC LIMIT 8"
        ).fetchall()
    ]
    by_category = [
        {"label": r["category"] or "Unspecified", "count": r["c"]}
        for r in conn.execute(
            "SELECT category, COUNT(*) AS c FROM match_logs WHERE category IS NOT NULL AND category != '' GROUP BY category ORDER BY c DESC"
        ).fetchall()
    ]
    by_level = [
        {"label": LEVEL_LABELS.get(r["level"], r["level"]).split(" (")[0] if r["level"] else "Unspecified", "count": r["c"]}
        for r in conn.execute(
            "SELECT level, COUNT(*) AS c FROM match_logs WHERE level IS NOT NULL AND level != '' GROUP BY level ORDER BY c DESC"
        ).fetchall()
    ]
    recent_matches = [
        {
            "id": r["id"],
            "country": r["country"] or "—",
            "state": r["state"] or "All",
            "level": LEVEL_LABELS.get(r["level"], r["level"]).split(" (")[0] if r["level"] else "—",
            "category": r["category"] or "—",
            "results_count": r["results_count"],
            "created_at": r["created_at"],
        }
        for r in conn.execute(
            "SELECT id, country, state, level, category, results_count, created_at FROM match_logs ORDER BY id DESC LIMIT 15"
        ).fetchall()
    ]
    recent_profiles = []
    for r in conn.execute(
        "SELECT id, label, profile_json, created_at FROM student_profiles ORDER BY id DESC LIMIT 15"
    ).fetchall():
        try:
            pf = json.loads(r["profile_json"])
        except json.JSONDecodeError:
            pf = {}
        recent_profiles.append({
            "id": r["id"],
            "label": r["label"],
            "country": pf.get("country") or "—",
            "state": pf.get("state") or "All",
            "level": LEVEL_LABELS.get(pf.get("level", ""), pf.get("level", "")).split(" (")[0] or "—",
            "category": pf.get("category") or "—",
            "pct_10": pf.get("pct_10") or "",
            "pct_12": pf.get("pct_12") or "",
            "created_at": r["created_at"],
        })
    recent_users = [
        {
            "id": r["id"],
            "name": r["name"],
            "email_masked": _mask_email(r["email"]),
            "created_at": r["created_at"],
        }
        for r in conn.execute(
            "SELECT id, name, email, created_at FROM users ORDER BY id DESC LIMIT 15"
        ).fetchall()
    ]
    active_sessions = [
        {
            "visitor_id": r["owner_key"][:14] + ("…" if len(r["owner_key"]) > 14 else ""),
            "kind": "Registered User" if r["owner_key"].startswith("user:") else "Guest Visitor",
            "last_page": r["last_page"] or "home",
            "location": f"{r['state']}, {r['country']}" if r["state"] and r["state"] != "All" and r["country"] else (r["country"] or "—"),
            "last_seen_at": r["last_seen_at"],
        }
        for r in conn.execute(
            "SELECT owner_key, last_page, country, state, last_seen_at FROM active_visitors ORDER BY last_seen_at DESC LIMIT 15"
        ).fetchall()
    ]

    return {
        "summary": {
            "active_now": active_now,
            "active_24h": active_24h,
            "total_visitors": total_visitors,
            "total_users": total_users,
            "total_profiles": total_profiles,
            "total_bookmarks": total_bookmarks,
            "total_matches": total_matches,
            "total_web_searches": total_web_searches,
            "total_scholarships": total_scholarships,
            "community_added": community_added,
            "total_portals": total_portals,
        },
        "top_states": top_states,
        "by_category": by_category,
        "by_level": by_level,
        "recent_profiles": recent_profiles,
        "recent_matches": recent_matches,
        "recent_users": recent_users,
        "active_sessions": active_sessions,
    }


def _list_field(val: Any, default: list[str]) -> list[str]:
    if isinstance(val, list):
        items = [str(x).strip() for x in val if str(x).strip()]
        return items or default
    if isinstance(val, str) and val.strip():
        return [x.strip() for x in val.split(",") if x.strip()]
    return default


def make_handler(db_path: Path | None = None, frontend_dir: Path | None = None):
    static_root = (frontend_dir or FRONTEND_DIR).resolve()

    class ScholarshipHandler(BaseHTTPRequestHandler):
        server_version = "ScholarshipFinder/1.0"

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            # Concise structured console output
            print(f"[{self.log_date_time_string()}] {self.address_string()} - {format % args}")

        # -------- Response Helpers --------
        def _send_security_headers(self) -> None:
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header(
                "Access-Control-Allow-Headers", "Content-Type, Authorization, X-Client-Id"
            )
            self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")

        def _send_json(self, status: int, payload: Any) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self._send_security_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _send_error_json(self, status: int, message: str) -> None:
            self._send_json(status, {"error": message})

        def _read_json(self) -> dict[str, Any]:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                raise ValueError("Invalid Content-Length header.")
            if length > MAX_REQUEST_BODY_BYTES:
                raise ValueError("Request body too large.")
            if length <= 0:
                return {}
            body = self.rfile.read(length)
            try:
                data = json.loads(body.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                raise ValueError("Request body must be valid JSON.")
            if not isinstance(data, dict):
                raise ValueError("JSON body must be an object.")
            return data

        def _open_db(self) -> sqlite3.Connection:
            return get_connection(db_path)

        def _get_owner(self, conn: sqlite3.Connection) -> tuple[str, dict[str, Any] | None]:
            return resolve_owner(
                conn,
                self.headers.get("Authorization", ""),
                self.headers.get("X-Client-Id", ""),
            )

        # -------- HTTP Verbs --------
        def do_OPTIONS(self) -> None:  # noqa: N802
            self.send_response(HTTPStatus.NO_CONTENT)
            self._send_security_headers()
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path
            qs = urllib.parse.parse_qs(parsed.query)

            if path.startswith("/api/"):
                self._handle_api_get(path, qs)
            else:
                self._serve_static(path)

        def do_POST(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            self._handle_api_post(parsed.path)

        def do_DELETE(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            self._handle_api_delete(parsed.path)

        # -------- API GET --------
        def _handle_api_get(self, path: str, qs: dict[str, list[str]]) -> None:
            conn = self._open_db()
            try:
                if path == "/api/health":
                    total = conn.execute("SELECT COUNT(*) AS c FROM scholarships").fetchone()["c"]
                    portals = conn.execute("SELECT COUNT(*) AS c FROM portals").fetchone()["c"]
                    self._send_json(200, {
                        "status": "ok",
                        "scholarships": total,
                        "portals": portals,
                        "google_api_configured": bool((GOOGLE_API_KEY and GOOGLE_CSE_ID) or SERPAPI_KEY),
                    })
                    return

                if path == "/api/options":
                    self._send_json(200, {
                        "countries": COUNTRIES_AND_STATES,
                        "levels": [{"value": k, "label": v} for k, v in LEVEL_LABELS.items()],
                        "streams": [{"value": k, "label": v} for k, v in STREAM_LABELS.items()],
                        "categories": [{"value": k, "label": v} for k, v in CATEGORY_LABELS.items()],
                        "minority_groups": ["Muslim", "Christian", "Sikh", "Buddhist", "Jain", "Parsi"],
                        "genders": ["All", "Female", "Male", "Transgender / Non-Binary"],
                        "currencies": ["INR", "USD", "GBP", "CAD", "EUR", "AUD"],
                        "boards": ["CBSE", "ICSE", "State Board", "IB / Cambridge", "NIOS / Open School", "Other"],
                        "institution_types": [
                            {"value": "govt", "label": "Government School / College"},
                            {"value": "aided", "label": "Government-Aided"},
                            {"value": "private", "label": "Private Recognized"},
                            {"value": "premier", "label": "Premier (IIT / NIT / IIM / AIIMS / NLU / Top NIRF)"},
                        ],
                        "residence_areas": [
                            {"value": "rural", "label": "Rural / Village"},
                            {"value": "semi_urban", "label": "Semi-Urban / Town"},
                            {"value": "urban", "label": "Urban / City"},
                        ],
                        "study_years": ["School Student", "1st Year", "2nd Year", "3rd Year", "4th Year / Final", "Completed / Gap Year"],
                        "parent_occupations": [
                            "Salaried (Private)",
                            "Salaried (Government)",
                            "Farmer / Agriculture",
                            "Self-Employed / Small Business",
                            "Daily Wage / Informal Sector",
                            "Pensioner / Retired",
                            "Homemaker / Unemployed",
                            "Other / Prefer not to say",
                        ],
                        "exams": ["None", "JEE Main / Advanced", "NEET UG / PG", "CUET", "GATE", "CAT", "CLAT", "State CET", "NMMS / NTSE", "CSIR / UGC NET", "IELTS / TOEFL / GRE"],
                        "special_tags": [
                            {"value": "first_gen", "label": "First-generation learner"},
                            {"value": "govt_school", "label": "Government school student"},
                            {"value": "rural", "label": "Rural area background"},
                            {"value": "pwd", "label": "Differently-abled / PwD (≥40%)"},
                            {"value": "single_parent", "label": "Single parent household"},
                            {"value": "orphan", "label": "Orphan / ward of martyr"},
                            {"value": "sports", "label": "State / National athlete"},
                            {"value": "premier_institute", "label": "Top institute (IIT/NIT/IIM/AIIMS/NIRF)"},
                        ],
                    })
                    return

                if path == "/api/stats":
                    rows = conn.execute(
                        "SELECT type, COUNT(*) AS c FROM scholarships GROUP BY type"
                    ).fetchall()
                    by_type = {r["type"]: r["c"] for r in rows}
                    total_portals = conn.execute("SELECT COUNT(*) AS c FROM portals").fetchone()["c"]
                    state_portals = conn.execute(
                        "SELECT COUNT(*) AS c FROM portals WHERE region_type = 'state'"
                    ).fetchone()["c"]
                    community = conn.execute(
                        "SELECT COUNT(*) AS c FROM scholarships WHERE source_status = 'community'"
                    ).fetchone()["c"]
                    active_now = conn.execute(
                        "SELECT COUNT(*) AS c FROM active_visitors WHERE last_seen_at >= datetime('now', '-15 minutes')"
                    ).fetchone()["c"]
                    total_profiles = conn.execute("SELECT COUNT(*) AS c FROM student_profiles").fetchone()["c"]
                    total_users = conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
                    total_matches = conn.execute("SELECT COUNT(*) AS c FROM match_logs").fetchone()["c"]
                    self._send_json(200, {
                        "total_scholarships": sum(by_type.values()),
                        "by_type": by_type,
                        "total_portals": total_portals,
                        "state_portals": state_portals,
                        "community_added": community,
                        "active_now": active_now,
                        "total_profiles": total_profiles,
                        "total_users": total_users,
                        "total_matches": total_matches,
                    })
                    return

                if path == "/api/analytics":
                    owner_key, _ = self._get_owner(conn)
                    _touch_visitor(conn, owner_key, page="dashboard")
                    self._send_json(200, _compute_analytics(conn))
                    return

                if path == "/api/scholarships":
                    stype = qs.get("type", [""])[0].strip().lower()
                    country = qs.get("country", [""])[0].strip()
                    state = qs.get("state", [""])[0].strip()
                    search = qs.get("q", [""])[0].strip().lower()
                    level = qs.get("level", [""])[0].strip()
                    featured = qs.get("featured", [""])[0].strip()

                    clauses = ["1=1"]
                    params: list[Any] = []
                    if stype in VALID_TYPES:
                        clauses.append("type = ?")
                        params.append(stype)
                    if country and country != "All":
                        clauses.append("(country = ? OR country = 'International')")
                        params.append(country)
                    if featured == "1":
                        clauses.append("is_featured = 1")

                    rows = conn.execute(
                        f"SELECT * FROM scholarships WHERE {' AND '.join(clauses)} ORDER BY is_featured DESC, type ASC, title ASC",
                        params,
                    ).fetchall()
                    items = [deserialize_scholarship(r) for r in rows]

                    if state and state != "All":
                        items = [s for s in items if "All" in s["states"] or state in s["states"]]
                    if level and level != "All":
                        items = [s for s in items if "All" in s["levels"] or level in s["levels"]]
                    if search:
                        items = [
                            s for s in items
                            if search in (
                                f"{s['title']} {s['provider']} {s['description']} "
                                f"{s['portal_name']} {' '.join(s['states'])} {' '.join(s['categories'])}"
                            ).lower()
                        ]
                    self._send_json(200, {"scholarships": items, "total": len(items)})
                    return

                if path.startswith("/api/scholarships/"):
                    sch_id = urllib.parse.unquote(path[len("/api/scholarships/"):]).strip()
                    row = conn.execute("SELECT * FROM scholarships WHERE id = ?", (sch_id,)).fetchone()
                    if not row:
                        self._send_error_json(404, "Scholarship not found.")
                        return
                    self._send_json(200, deserialize_scholarship(row))
                    return

                if path == "/api/portals":
                    region_type = qs.get("type", [""])[0].strip().lower()
                    country = qs.get("country", [""])[0].strip()
                    state = qs.get("state", [""])[0].strip()
                    search = qs.get("q", [""])[0].strip().lower()

                    clauses = ["1=1"]
                    params = []
                    if region_type in VALID_TYPES:
                        clauses.append("region_type = ?")
                        params.append(region_type)
                    if country and country != "All":
                        clauses.append("(country = ? OR country = 'International')")
                        params.append(country)
                    if state and state != "All":
                        clauses.append("(state = ? OR state = 'All')")
                        params.append(state)

                    rows = conn.execute(
                        f"SELECT * FROM portals WHERE {' AND '.join(clauses)} ORDER BY CASE region_type WHEN 'central' THEN 0 WHEN 'state' THEN 1 WHEN 'private' THEN 2 ELSE 3 END, state ASC, name ASC",
                        params,
                    ).fetchall()
                    portals = [deserialize_portal(r) for r in rows]
                    if search:
                        portals = [
                            p for p in portals
                            if search in f"{p['name']} {p['state']} {p['country']} {p['description']} {p['schemes_note']}".lower()
                        ]
                    self._send_json(200, {"portals": portals, "total": len(portals)})
                    return

                if path == "/api/bookmarks":
                    owner_key, _ = self._get_owner(conn)
                    rows = conn.execute(
                        "SELECT * FROM bookmarks WHERE owner_key = ? ORDER BY created_at DESC",
                        (owner_key,),
                    ).fetchall()
                    items = [dict(r) for r in rows]
                    self._send_json(200, {"bookmarks": items, "total": len(items)})
                    return

                if path == "/api/profiles":
                    owner_key, _ = self._get_owner(conn)
                    rows = conn.execute(
                        "SELECT id, label, profile_json, created_at, updated_at FROM student_profiles WHERE owner_key = ? ORDER BY updated_at DESC",
                        (owner_key,),
                    ).fetchall()
                    profiles = [
                        {
                            "id": r["id"],
                            "label": r["label"],
                            "profile": json.loads(r["profile_json"]),
                            "created_at": r["created_at"],
                            "updated_at": r["updated_at"],
                        }
                        for r in rows
                    ]
                    self._send_json(200, {"profiles": profiles})
                    return

                if path == "/api/history":
                    owner_key, _ = self._get_owner(conn)
                    match_rows = conn.execute(
                        """
                        SELECT id, country, state, level, category, results_count, profile_json, created_at
                        FROM match_logs
                        WHERE owner_key = ?
                        ORDER BY id DESC LIMIT 40
                        """,
                        (owner_key,),
                    ).fetchall()
                    match_history = []
                    for r in match_rows:
                        try:
                            prof = json.loads(r["profile_json"] or "{}")
                        except json.JSONDecodeError:
                            prof = {}
                        match_history.append({
                            "id": r["id"],
                            "country": r["country"] or "India",
                            "state": r["state"] or "All",
                            "level": r["level"] or "",
                            "level_label": LEVEL_LABELS.get(r["level"], r["level"]).split(" (")[0] if r["level"] else "—",
                            "category": r["category"] or "General",
                            "results_count": r["results_count"],
                            "profile": prof,
                            "created_at": r["created_at"],
                        })
                    web_rows = conn.execute(
                        """
                        SELECT id, query, provider, results_count, created_at
                        FROM web_search_logs
                        WHERE owner_key = ?
                        ORDER BY id DESC LIMIT 40
                        """,
                        (owner_key,),
                    ).fetchall()
                    web_history = [dict(r) for r in web_rows]
                    self._send_json(200, {
                        "match_history": match_history,
                        "web_history": web_history,
                        "total": len(match_history) + len(web_history),
                    })
                    return

                if path == "/api/feed.json":
                    s_rows = conn.execute("SELECT * FROM scholarships ORDER BY is_featured DESC, title ASC").fetchall()
                    p_rows = conn.execute("SELECT * FROM portals ORDER BY region_type ASC, name ASC").fetchall()
                    self._send_json(200, {
                        "name": "Scholarship Finder Open Feed",
                        "version": "2.1",
                        "scholarships": [deserialize_scholarship(r) for r in s_rows],
                        "portals": [deserialize_portal(r) for r in p_rows],
                    })
                    return

                if path == "/api/auth/me":
                    _, user = self._get_owner(conn)
                    self._send_json(200, {"user": user})
                    return

                self._send_error_json(404, "API endpoint not found.")
            finally:
                conn.close()

        # -------- API POST --------
        def _handle_api_post(self, path: str) -> None:
            try:
                body = self._read_json()
            except ValueError as exc:
                self._send_error_json(400, str(exc))
                return

            conn = self._open_db()
            try:
                if path == "/api/heartbeat":
                    owner_key, _ = self._get_owner(conn)
                    _touch_visitor(
                        conn,
                        owner_key,
                        page=str(body.get("page") or "home"),
                        country=str(body.get("country") or ""),
                        state=str(body.get("state") or ""),
                    )
                    active_now = conn.execute(
                        "SELECT COUNT(*) AS c FROM active_visitors WHERE last_seen_at >= datetime('now', '-15 minutes')"
                    ).fetchone()["c"]
                    self._send_json(200, {"ok": True, "active_now": active_now})
                    return

                if path == "/api/match":
                    owner_key, _ = self._get_owner(conn)
                    include_not = bool(body.get("include_not_eligible", False))
                    rows = conn.execute("SELECT * FROM scholarships").fetchall()
                    all_sch = [deserialize_scholarship(r) for r in rows]
                    match_out = match_scholarships(all_sch, body, include_not_eligible=include_not)
                    _touch_visitor(
                        conn,
                        owner_key,
                        page="results",
                        country=str(body.get("country") or "India"),
                        state=str(body.get("state") or "All"),
                    )

                    # Recommended official portals for this student's country & state
                    country = str(body.get("country") or "India").strip()
                    state = str(body.get("state") or "All").strip()
                    portal_rows = conn.execute(
                        """
                        SELECT * FROM portals
                        WHERE (country = ? AND (state = 'All' OR state = ?))
                           OR (country = 'International' AND ? != 'domestic')
                        ORDER BY CASE region_type
                            WHEN 'state' THEN 0
                            WHEN 'central' THEN 1
                            WHEN 'private' THEN 2
                            ELSE 3 END,
                            CASE id WHEN 'portal-nsp' THEN 0 WHEN 'portal-aicte' THEN 1 WHEN 'portal-inspire' THEN 2 WHEN 'portal-buddy4study' THEN 0 ELSE 5 END,
                            name ASC
                        """,
                        (country, state, str(body.get("study_scope") or "both")),
                    ).fetchall()
                    recommended_portals = [deserialize_portal(r) for r in portal_rows]
                    # Keep state + top central + private aggregators tidy
                    rec_state = [p for p in recommended_portals if p["region_type"] == "state" and p["state"] == state]
                    rec_central = [p for p in recommended_portals if p["region_type"] == "central"][:4]
                    rec_private = [p for p in recommended_portals if p["region_type"] == "private"][:3]

                    # Quick search links (instant, zero network wait)
                    from backend.discovery import build_google_search_links
                    google_links = build_google_search_links(body)

                    # Log eligibility match search + profile JSON so user can review & re-run history
                    safe_profile = {k: v for k, v in body.items() if k not in {"password", "token"}}
                    conn.execute(
                        "INSERT INTO match_logs (owner_key, country, state, level, category, results_count, profile_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (
                            owner_key,
                            country,
                            state,
                            str(body.get("level") or ""),
                            str(body.get("category") or ""),
                            match_out["counts"]["total"],
                            json.dumps(safe_profile)[:8000],
                        ),
                    )
                    conn.commit()

                    self._send_json(200, {
                        **match_out,
                        "recommended_portals": rec_state + rec_central + rec_private,
                        "google_links": google_links,
                    })
                    return

                if path == "/api/discover":
                    ip = self.client_address[0]
                    if _rate_limited(f"discover:{ip}", limit=25, window_seconds=60.0):
                        self._send_error_json(429, "Too many web searches. Please wait a moment and try again.")
                        return
                    profile = body.get("profile") if isinstance(body.get("profile"), dict) else body
                    custom_query = str(body.get("query") or "")[:200]
                    source = str(body.get("source") or "all")[:30]
                    try:
                        raw_limit = int(body.get("limit") or 10)
                    except (TypeError, ValueError):
                        raw_limit = 10
                    limit = max(3, min(15, raw_limit))
                    data = discover_scholarships(conn, profile, custom_query=custom_query, limit=limit, source=source)
                    owner_key, _ = self._get_owner(conn)
                    _touch_visitor(conn, owner_key, page="discover")
                    conn.execute(
                        "INSERT INTO web_search_logs (owner_key, query, provider, results_count) VALUES (?, ?, ?, ?)",
                        (
                            owner_key,
                            str(data.get("query") or custom_query)[:240],
                            str(data.get("provider") or "")[:80],
                            len(data.get("results") or []),
                        ),
                    )
                    conn.commit()
                    self._send_json(200, data)
                    return

                if path.startswith("/api/scholarships/") and path.endswith("/sync-dates"):
                    ip = self.client_address[0]
                    if _rate_limited(f"sync:{ip}", limit=20, window_seconds=60.0):
                        self._send_error_json(429, "Too many sync checks. Please wait a moment.")
                        return
                    sch_id = urllib.parse.unquote(
                        path[len("/api/scholarships/"):-len("/sync-dates")]
                    ).strip()
                    row = conn.execute("SELECT * FROM scholarships WHERE id = ?", (sch_id,)).fetchone()
                    if not row:
                        self._send_error_json(404, "Scholarship not found.")
                        return
                    from backend.date_sync import sync_dates_from_official_url

                    sync_res = sync_dates_from_official_url(conn, sch_id, row["official_url"])
                    refreshed = conn.execute("SELECT * FROM scholarships WHERE id = ?", (sch_id,)).fetchone()
                    self._send_json(200, {**sync_res, "scholarship": deserialize_scholarship(refreshed)})
                    return

                if path == "/api/scholarships":
                    try:
                        title = str(body.get("title") or "").strip()[:160]
                        provider = str(body.get("provider") or "").strip()[:120]
                        stype = str(body.get("type") or "private").strip().lower()
                        country = str(body.get("country") or "India").strip()[:60]
                        official_url = _validate_url(str(body.get("official_url") or ""))
                        award_amount = str(body.get("award_amount") or "").strip()[:120]
                        apply_start_date = str(body.get("apply_start_date") or "").strip()[:60]
                        apply_end_date = str(body.get("apply_end_date") or "").strip()[:60]
                        default_window = (
                            f"{apply_start_date} – {apply_end_date}"
                            if apply_start_date and apply_end_date
                            else (apply_end_date or apply_start_date or "Check official portal")
                        )
                        deadline_window = str(body.get("deadline_window") or default_window).strip()[:120]
                        description = str(body.get("description") or "").strip()[:1200]
                        portal_name = str(body.get("portal_name") or provider).strip()[:100]

                        if len(title) < 4:
                            raise ValueError("Scholarship title must be at least 4 characters.")
                        if len(provider) < 2:
                            raise ValueError("Provider / organization name is required.")
                        if stype not in VALID_TYPES:
                            raise ValueError("Type must be central, state, private, or international.")
                        if not award_amount:
                            raise ValueError("Award / benefit amount is required.")
                        if len(description) < 10:
                            raise ValueError("Please add a brief description (at least 10 characters).")

                        states = _list_field(body.get("states"), ["All"])
                        levels = _list_field(body.get("levels"), ["ug"])
                        streams = _list_field(body.get("streams"), ["Any"])
                        categories = _list_field(body.get("categories"), ["All"])
                        genders = _list_field(body.get("genders"), ["All"])
                        income_raw = body.get("income_max_inr")
                        income_max = float(income_raw) if income_raw not in (None, "") else None
                        pct_raw = body.get("min_percentage")
                        min_pct = float(pct_raw) if pct_raw not in (None, "") else None
                        if min_pct is not None and not (0 <= min_pct <= 100):
                            raise ValueError("Minimum percentage must be between 0 and 100.")
                        elig_bullets = _list_field(body.get("eligibility_summary"), [description[:140]])
                        docs = _list_field(body.get("documents"), ["Identity proof", "Academic marksheet", "Income / Category certificate (if applicable)"])
                        study_scope = str(body.get("study_scope") or ("abroad" if stype == "international" else "domestic")).strip().lower()
                        if study_scope not in {"domestic", "abroad", "both"}:
                            study_scope = "domestic"

                        new_id = f"comm-{_slugify(title)}-{uuid.uuid4().hex[:6]}"
                        conn.execute(
                            """
                            INSERT INTO scholarships (
                                id, title, provider, type, country, states_json, study_scope,
                                levels_json, streams_json, categories_json, minority_groups_json,
                                genders_json, income_max_inr, income_max_usd, min_percentage,
                                special_tags_json, award_amount, deadline_window, apply_start_date,
                                apply_end_date, official_url, portal_name, description,
                                eligibility_summary_json, documents_json, source_status, is_featured
                            ) VALUES (
                                ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, NULL, ?, '[]',
                                ?, ?, ?, ?, ?, ?, ?, ?, ?, 'community', 0
                            )
                            """,
                            (
                                new_id, title, provider, stype, country,
                                json.dumps(states), study_scope, json.dumps(levels),
                                json.dumps(streams), json.dumps(categories),
                                json.dumps(genders), income_max, min_pct,
                                award_amount, deadline_window, apply_start_date,
                                apply_end_date, official_url, portal_name,
                                description, json.dumps(elig_bullets), json.dumps(docs),
                            ),
                        )
                        conn.commit()
                        row = conn.execute("SELECT * FROM scholarships WHERE id = ?", (new_id,)).fetchone()
                        self._send_json(201, {"scholarship": deserialize_scholarship(row), "message": "Scholarship added to database!"})
                    except ValueError as exc:
                        self._send_error_json(400, str(exc))
                    return

                if path == "/api/bookmarks":
                    owner_key, _ = self._get_owner(conn)
                    try:
                        item_kind = str(body.get("item_kind") or "scholarship").strip()
                        if item_kind not in {"scholarship", "web"}:
                            item_kind = "scholarship"
                        url = _validate_url(str(body.get("url") or ""))
                        item_key = str(body.get("item_key") or url).strip()[:400]
                        title = str(body.get("title") or "").strip()[:200]
                        if not title:
                            raise ValueError("Bookmark title is required.")
                        conn.execute(
                            """
                            INSERT INTO bookmarks (owner_key, item_kind, item_key, title, provider, url, type, award_amount, deadline_window, note)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            ON CONFLICT(owner_key, item_key) DO UPDATE SET
                                title = excluded.title,
                                note = excluded.note
                            """,
                            (
                                owner_key, item_kind, item_key, title,
                                str(body.get("provider") or "")[:120],
                                url,
                                str(body.get("type") or "private")[:30],
                                str(body.get("award_amount") or "")[:120],
                                str(body.get("deadline_window") or "")[:120],
                                str(body.get("note") or "")[:300],
                            ),
                        )
                        conn.commit()
                        row = conn.execute(
                            "SELECT * FROM bookmarks WHERE owner_key = ? AND item_key = ?",
                            (owner_key, item_key),
                        ).fetchone()
                        self._send_json(201, {"bookmark": dict(row)})
                    except ValueError as exc:
                        self._send_error_json(400, str(exc))
                    return

                if path == "/api/profiles":
                    owner_key, _ = self._get_owner(conn)
                    label = str(body.get("label") or "").strip()[:80]
                    profile = body.get("profile")
                    if not label or not isinstance(profile, dict):
                        self._send_error_json(400, "Profile label and profile data are required.")
                        return
                    cur = conn.execute(
                        "INSERT INTO student_profiles (owner_key, label, profile_json) VALUES (?, ?, ?)",
                        (owner_key, label, json.dumps(profile)),
                    )
                    conn.commit()
                    self._send_json(201, {"id": cur.lastrowid, "label": label, "profile": profile})
                    return

                if path == "/api/auth/register":
                    ip = self.client_address[0]
                    if _rate_limited(f"auth:{ip}", limit=15, window_seconds=60.0):
                        self._send_error_json(429, "Too many attempts. Please wait a minute.")
                        return
                    try:
                        password = str(body.get("password") or "")
                        confirm = body.get("confirm_password")
                        if confirm is not None and str(confirm) != password:
                            raise ValueError("Passwords do not match.")
                        res = create_user(
                            conn,
                            str(body.get("name") or ""),
                            str(body.get("email") or ""),
                            password,
                            phone=str(body.get("phone") or ""),
                            preferred_state=str(body.get("preferred_state") or ""),
                            role=str(body.get("role") or "student"),
                            remember=bool(body.get("remember", True)),
                        )
                        self._send_json(201, res)
                    except ValueError as exc:
                        self._send_error_json(400, str(exc))
                    return

                if path == "/api/auth/login":
                    ip = self.client_address[0]
                    if _rate_limited(f"auth:{ip}", limit=15, window_seconds=60.0):
                        self._send_error_json(429, "Too many attempts. Please wait a minute.")
                        return
                    try:
                        res = login_user(
                            conn,
                            str(body.get("email") or ""),
                            str(body.get("password") or ""),
                            remember=bool(body.get("remember", True)),
                        )
                        self._send_json(200, res)
                    except ValueError as exc:
                        self._send_error_json(401, str(exc))
                    return

                if path == "/api/auth/profile":
                    _, user = self._get_owner(conn)
                    if not user:
                        self._send_error_json(401, "Please sign in first.")
                        return
                    try:
                        updated = update_user_profile(
                            conn,
                            user["id"],
                            str(body.get("name") or ""),
                            phone=str(body.get("phone") or ""),
                            preferred_state=str(body.get("preferred_state") or ""),
                            role=str(body.get("role") or "student"),
                        )
                        self._send_json(200, {"user": updated})
                    except ValueError as exc:
                        self._send_error_json(400, str(exc))
                    return

                if path == "/api/auth/change-password":
                    _, user = self._get_owner(conn)
                    if not user:
                        self._send_error_json(401, "Please sign in first.")
                        return
                    try:
                        new_pw = str(body.get("new_password") or "")
                        confirm_pw = body.get("confirm_password")
                        if confirm_pw is not None and str(confirm_pw) != new_pw:
                            raise ValueError("New passwords do not match.")
                        change_user_password(
                            conn,
                            user["id"],
                            str(body.get("current_password") or ""),
                            new_pw,
                        )
                        self._send_json(200, {"ok": True, "message": "Password updated successfully."})
                    except ValueError as exc:
                        self._send_error_json(400, str(exc))
                    return

                if path == "/api/auth/logout":
                    auth = self.headers.get("Authorization", "")
                    if auth.startswith("Bearer "):
                        revoke_session(conn, auth[7:].strip())
                    self._send_json(200, {"ok": True})
                    return

                self._send_error_json(404, "API endpoint not found.")
            finally:
                conn.close()

        # -------- API DELETE --------
        def _handle_api_delete(self, path: str) -> None:
            conn = self._open_db()
            try:
                owner_key, _ = self._get_owner(conn)
                if path == "/api/history":
                    conn.execute("DELETE FROM match_logs WHERE owner_key = ?", (owner_key,))
                    conn.execute("DELETE FROM web_search_logs WHERE owner_key = ?", (owner_key,))
                    conn.commit()
                    self._send_json(200, {"ok": True})
                    return

                if path.startswith("/api/history/"):
                    qs = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
                    kind = qs.get("kind", ["match"])[0].strip().lower()
                    hid = path[len("/api/history/"):].strip()
                    if not hid.isdigit():
                        self._send_error_json(400, "Invalid history ID.")
                        return
                    table = "web_search_logs" if kind == "web" else "match_logs"
                    conn.execute(
                        f"DELETE FROM {table} WHERE id = ? AND owner_key = ?",
                        (int(hid), owner_key),
                    )
                    conn.commit()
                    self._send_json(200, {"ok": True})
                    return

                if path.startswith("/api/bookmarks/"):
                    bid = path[len("/api/bookmarks/"):].strip()
                    if bid.isdigit():
                        conn.execute(
                            "DELETE FROM bookmarks WHERE id = ? AND owner_key = ?",
                            (int(bid), owner_key),
                        )
                    else:
                        item_key = urllib.parse.unquote(bid)
                        conn.execute(
                            "DELETE FROM bookmarks WHERE item_key = ? AND owner_key = ?",
                            (item_key, owner_key),
                        )
                    conn.commit()
                    self._send_json(200, {"ok": True})
                    return

                if path.startswith("/api/profiles/"):
                    pid = path[len("/api/profiles/"):].strip()
                    if not pid.isdigit():
                        self._send_error_json(400, "Invalid profile ID.")
                        return
                    conn.execute(
                        "DELETE FROM student_profiles WHERE id = ? AND owner_key = ?",
                        (int(pid), owner_key),
                    )
                    conn.commit()
                    self._send_json(200, {"ok": True})
                    return

                if path.startswith("/api/scholarships/"):
                    sch_id = urllib.parse.unquote(path[len("/api/scholarships/"):]).strip()
                    row = conn.execute(
                        "SELECT source_status FROM scholarships WHERE id = ?", (sch_id,)
                    ).fetchone()
                    if not row:
                        self._send_error_json(404, "Scholarship not found.")
                        return
                    if row["source_status"] != "community":
                        self._send_error_json(403, "Verified built-in scholarships cannot be deleted.")
                        return
                    conn.execute("DELETE FROM scholarships WHERE id = ?", (sch_id,))
                    conn.commit()
                    self._send_json(200, {"ok": True})
                    return

                self._send_error_json(404, "API endpoint not found.")
            finally:
                conn.close()

        # -------- Static Frontend --------
        def _serve_static(self, raw_path: str) -> None:
            clean = urllib.parse.unquote(raw_path).lstrip("/")
            if not clean:
                clean = "index.html"
            candidate = (static_root / clean).resolve()
            # Prevent path traversal outside frontend/
            try:
                candidate.relative_to(static_root)
            except ValueError:
                self._send_error_json(403, "Forbidden.")
                return

            if not candidate.is_file():
                # SPA fallback for client routes
                if "." not in Path(clean).name:
                    candidate = static_root / "index.html"
                else:
                    self._send_error_json(404, "File not found.")
                    return

            ctype, _ = mimetypes.guess_type(str(candidate))
            if not ctype:
                ctype = "application/octet-stream"
            data = candidate.read_bytes()
            self.send_response(200)
            self._send_security_headers()
            self.send_header("Content-Type", f"{ctype}; charset=utf-8" if ctype.startswith(("text/", "application/javascript", "application/json", "image/svg")) else ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-cache" if candidate.suffix in {".html", ".js", ".css"} else "public, max-age=86400")
            self.end_headers()
            self.wfile.write(data)

    return ScholarshipHandler


def run_server(host: str = HOST, port: int = PORT) -> None:
    db_file = init_db(seed=True)
    handler = make_handler(db_path=db_file, frontend_dir=FRONTEND_DIR)
    httpd = ThreadingHTTPServer((host, port), handler)
    print("")
    print("  =====================================================")
    print("   Scholarship Finder is running!")
    print(f"   Open:     http://{host}:{port}")
    print(f"   API:      http://{host}:{port}/api/health")
    print(f"   Database: {db_file}")
    google_mode = (
        "Google CSE API"
        if (GOOGLE_API_KEY and GOOGLE_CSE_ID)
        else "SerpAPI Google"
        if SERPAPI_KEY
        else "Live Web Fallback + Direct Google Search Links"
    )
    print(f"   Search:   {google_mode}")
    print("   Press Ctrl+C to stop.")
    print("  =====================================================")
    print("")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Scholarship Finder...")
    finally:
        httpd.server_close()
