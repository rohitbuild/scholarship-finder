"""Automated unit & integration tests for Scholarship Finder backend and REST API."""

from __future__ import annotations

import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

from backend.config import FRONTEND_DIR
from backend.db import deserialize_scholarship, get_connection, init_db
from backend.discovery import build_google_search_links
from backend.matcher import match_scholarships
from backend.server import make_handler


class ScholarshipFinderTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmpdir.name) / "test.db"
        init_db(self.db_path, seed=True)

        handler = make_handler(db_path=self.db_path, frontend_dir=FRONTEND_DIR)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.port = self.server.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.tmpdir.cleanup()

    def _req(
        self,
        method: str,
        path: str,
        body: dict | None = None,
        headers: dict[str, str] | None = None,
    ) -> tuple[int, dict]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req_headers = {"Content-Type": "application/json", "X-Client-Id": "test_client_12345"}
        if headers:
            req_headers.update(headers)
        req = urllib.request.Request(self.base + path, data=data, headers=req_headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            try:
                return exc.code, json.loads(exc.read().decode("utf-8"))
            finally:
                exc.close()

    def test_health_and_options_and_stats(self) -> None:
        code, health = self._req("GET", "/api/health")
        self.assertEqual(code, 200)
        self.assertEqual(health["status"], "ok")
        self.assertGreaterEqual(health["scholarships"], 50)
        self.assertGreaterEqual(health["portals"], 40)

        code, opts = self._req("GET", "/api/options")
        self.assertEqual(code, 200)
        self.assertEqual(len(opts["countries"]["India"]), 36)

        code, stats = self._req("GET", "/api/stats")
        self.assertEqual(code, 200)
        self.assertGreaterEqual(stats["state_portals"], 36)

    def test_matcher_filters_state_and_category_correctly(self) -> None:
        conn = get_connection(self.db_path)
        rows = conn.execute("SELECT * FROM scholarships").fetchall()
        conn.close()
        all_sch = [deserialize_scholarship(r) for r in rows]

        mh_profile = {
            "country": "India",
            "state": "Maharashtra",
            "level": "ug",
            "stream": "Engineering",
            "category": "SC",
            "gender": "Female",
            "currency": "INR",
            "annual_income": 200000,
            "percentage": 85,
            "study_scope": "both",
        }
        out = match_scholarships(all_sch, mh_profile)
        titles = [r["title"] for r in out["results"]]
        self.assertTrue(any("MahaDBT" in t for t in titles))
        self.assertTrue(any("Pragati" in t for t in titles))
        self.assertTrue(any("Post-Matric Scholarship for SC" in t for t in titles))
        # Must NOT leak other states' exclusive schemes or Assam-only Ishan Uday
        self.assertFalse(any("UP Post-Matric" in t for t in titles))
        self.assertFalse(any("Ishan Uday" in t for t in titles))
        self.assertFalse(any("PMSSS" in t for t in titles))

        # Check Assam student DOES see Ishan Uday
        as_profile = {**mh_profile, "state": "Assam", "category": "General", "gender": "Male"}
        out_as = match_scholarships(all_sch, as_profile)
        as_titles = [r["title"] for r in out_as["results"]]
        self.assertTrue(any("Ishan Uday" in t for t in as_titles))
        self.assertFalse(any("Pragati" in t for t in as_titles))  # Female-only

    def test_match_api_returns_portals_and_google_links(self) -> None:
        code, data = self._req("POST", "/api/match", {
            "country": "India",
            "state": "Uttar Pradesh",
            "level": "class_11_12",
            "stream": "Science",
            "category": "OBC",
            "gender": "All",
            "currency": "INR",
            "annual_income": 150000,
            "percentage": 75,
        })
        self.assertEqual(code, 200)
        self.assertGreater(data["counts"]["total"], 0)
        portal_names = [p["name"] for p in data["recommended_portals"]]
        self.assertTrue(any("UP Scholarship" in n for n in portal_names))
        self.assertTrue(any("National Scholarship Portal" in n for n in portal_names))
        self.assertGreaterEqual(len(data["google_links"]), 5)

    def test_google_search_links_builder(self) -> None:
        links = build_google_search_links({
            "country": "India",
            "state": "Karnataka",
            "level": "ug",
            "category": "Minority",
            "stream": "Medical",
            "gender": "Female",
        })
        self.assertGreaterEqual(len(links), 5)
        self.assertTrue(all(lk["url"].startswith("https://www.google.com/search?q=") for lk in links))
        self.assertTrue(any("Karnataka" in lk["query"] for lk in links))

    def test_community_submission_and_url_validation(self) -> None:
        bad_code, _ = self._req("POST", "/api/scholarships", {
            "title": "Bad URL Scheme",
            "provider": "Test Org",
            "type": "private",
            "official_url": "javascript:alert(1)",
            "award_amount": "₹10,000",
            "description": "Attempted unsafe URL scheme test.",
        })
        self.assertEqual(bad_code, 400)

        ok_code, created = self._req("POST", "/api/scholarships", {
            "title": "Open Merit Demo Grant",
            "provider": "Demo Trust",
            "type": "private",
            "country": "India",
            "states": "All",
            "award_amount": "₹25,000/year",
            "official_url": "https://example.org/grant",
            "description": "Community test scholarship for UG students.",
        })
        self.assertEqual(ok_code, 201)
        sid = created["scholarship"]["id"]
        self.assertEqual(created["scholarship"]["source_status"], "community")

        # Cannot delete built-in verified scheme
        forb_code, _ = self._req("DELETE", "/api/scholarships/in-central-csss")
        self.assertEqual(forb_code, 403)

        # Can delete community scheme
        del_code, _ = self._req("DELETE", f"/api/scholarships/{sid}")
        self.assertEqual(del_code, 200)

    def test_bookmarks_profiles_and_auth_isolation(self) -> None:
        # Anonymous bookmark
        code, bm = self._req("POST", "/api/bookmarks", {
            "item_kind": "scholarship",
            "item_key": "in-central-csss",
            "title": "PM-USP CSSS",
            "url": "https://scholarships.gov.in",
            "type": "central",
        })
        self.assertEqual(code, 201)
        bid = bm["bookmark"]["id"]

        code, blist = self._req("GET", "/api/bookmarks")
        self.assertEqual(code, 200)
        self.assertEqual(blist["total"], 1)

        # Reject weak password & mismatched confirm password
        weak_code, _ = self._req("POST", "/api/auth/register", {
            "name": "Priya Patel",
            "email": "priya@example.com",
            "password": "short",
            "confirm_password": "short",
        })
        self.assertEqual(weak_code, 400)

        mismatch_code, _ = self._req("POST", "/api/auth/register", {
            "name": "Priya Patel",
            "email": "priya@example.com",
            "password": "SecurePassword123",
            "confirm_password": "DifferentPassword123",
        })
        self.assertEqual(mismatch_code, 400)

        # Register account with full profile details and verify isolation
        code, reg = self._req("POST", "/api/auth/register", {
            "name": "Priya Patel",
            "email": "priya@example.com",
            "password": "SecurePassword123",
            "confirm_password": "SecurePassword123",
            "phone": "+91 9876543210",
            "preferred_state": "Gujarat",
            "role": "student",
            "remember": True,
        })
        self.assertEqual(code, 201)
        self.assertEqual(reg["user"]["preferred_state"], "Gujarat")
        token = reg["token"]

        # Profile update & change password
        code, upd = self._req("POST", "/api/auth/profile", {
            "name": "Priya K. Patel",
            "phone": "+91 9876500000",
            "preferred_state": "Maharashtra",
            "role": "student",
        }, headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(code, 200)
        self.assertEqual(upd["user"]["name"], "Priya K. Patel")
        self.assertEqual(upd["user"]["preferred_state"], "Maharashtra")

        code, _ = self._req("POST", "/api/auth/change-password", {
            "current_password": "SecurePassword123",
            "new_password": "NewPassword456",
            "confirm_password": "NewPassword456",
        }, headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(code, 200)

        code, user_blist = self._req("GET", "/api/bookmarks", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(code, 200)
        self.assertEqual(user_blist["total"], 0)

        # Save & delete profile
        code, sp = self._req("POST", "/api/profiles", {
            "label": "My Gujarat Profile",
            "profile": {"country": "India", "state": "Gujarat", "level": "ug"},
        }, headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(code, 201)

        code, plist = self._req("GET", "/api/profiles", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(len(plist["profiles"]), 1)

        code, _ = self._req("DELETE", f"/api/profiles/{sp['id']}", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(code, 200)

        # Clean up anon bookmark
        code, _ = self._req("DELETE", f"/api/bookmarks/{bid}")
        self.assertEqual(code, 200)

        # Login works with updated password
        code, log_res = self._req("POST", "/api/auth/login", {
            "email": "priya@example.com",
            "password": "NewPassword456",
            "remember": False,
        })
        self.assertEqual(code, 200)
        self.assertEqual(log_res["user"]["email"], "priya@example.com")

    def test_static_frontend_served_and_traversal_blocked(self) -> None:
        with urllib.request.urlopen(self.base + "/", timeout=5) as resp:
            html = resp.read().decode("utf-8")
            self.assertEqual(resp.status, 200)
            self.assertIn("Scholarship", html)

        for seo_path in ("/robots.txt", "/sitemap.xml", "/manifest.json", "/js/fx3d.js", "/data/scholarships.json", "/data/portals.json", "/data/options.json"):
            with urllib.request.urlopen(self.base + seo_path, timeout=5) as resp:
                self.assertEqual(resp.status, 200)

        code, feed = self._req("GET", "/api/feed.json")
        self.assertEqual(code, 200)
        self.assertGreaterEqual(len(feed["scholarships"]), 100)
        self.assertGreaterEqual(len(feed["portals"]), 55)

    def test_search_history_recording_and_deletion(self) -> None:
        code, match_res = self._req("POST", "/api/match", {
            "country": "India",
            "state": "Maharashtra",
            "level": "ug",
            "stream": "Engineering",
            "category": "OBC",
            "pct_10": "88",
            "pct_12": "84",
            "annual_income": 200000,
            "currency": "INR",
        })
        self.assertEqual(code, 200)
        self.assertGreater(match_res["counts"]["total"], 0)

        code, hist = self._req("GET", "/api/history")
        self.assertEqual(code, 200)
        self.assertEqual(len(hist["match_history"]), 1)
        self.assertEqual(hist["match_history"][0]["profile"]["pct_10"], "88")
        hid = hist["match_history"][0]["id"]

        # Analytics exposes total_web_searches key
        code, analytics = self._req("GET", "/api/analytics")
        self.assertEqual(code, 200)
        self.assertIn("total_web_searches", analytics["summary"])

        # Delete single history entry & clear all
        code, _ = self._req("DELETE", f"/api/history/{hid}?kind=match")
        self.assertEqual(code, 200)
        code, hist2 = self._req("GET", "/api/history")
        self.assertEqual(hist2["total"], 0)
        code, _ = self._req("DELETE", "/api/history")
        self.assertEqual(code, 200)

        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(self.base + "/../backend/config.py", timeout=5)
        try:
            self.assertIn(ctx.exception.code, (403, 404))
        finally:
            ctx.exception.close()

    def test_heartbeat_analytics_and_apply_dates_and_10th_12th_marks(self) -> None:
        # Heartbeat tracks active visitors
        code, hb = self._req("POST", "/api/heartbeat", {
            "page": "home",
            "country": "India",
            "state": "Gujarat",
        })
        self.assertEqual(code, 200)
        self.assertGreaterEqual(hb["active_now"], 1)

        # Match using pct_10 & pct_12 (without latest percentage)
        code, match_res = self._req("POST", "/api/match", {
            "country": "India",
            "state": "Gujarat",
            "level": "ug",
            "stream": "Engineering",
            "category": "General",
            "pct_10": 92,
            "pct_12": 88,
            "percentage": "",
            "annual_income": 400000,
            "currency": "INR",
            "residence_area": "rural",
            "institution_type": "govt",
        })
        self.assertEqual(code, 200)
        self.assertGreater(match_res["counts"]["total"], 0)
        # Every returned scholarship must have Starting & Last apply dates
        for item in match_res["results"]:
            self.assertTrue(item.get("apply_start_date"))
            self.assertTrue(item.get("apply_end_date"))
        # Academic check should reference Class 12
        mysy = next((x for x in match_res["results"] if x["id"] == "in-state-gj-mysy"), None)
        self.assertIsNotNone(mysy)
        self.assertTrue(any("Class 12" in c["detail"] for c in mysy["checks"]))

        # Save a profile and register a user, then verify /api/analytics masks emails and hides secrets
        self._req("POST", "/api/profiles", {
            "label": "Aarav GJ",
            "profile": {"country": "India", "state": "Gujarat", "level": "ug", "category": "General", "pct_10": "92", "pct_12": "88"},
        })
        self._req("POST", "/api/auth/register", {
            "name": "Aarav Patel",
            "email": "aarav.patel@example.com",
            "password": "password999",
        })

        # Create community scheme with explicit starting and last dates
        code, comm = self._req("POST", "/api/scholarships", {
            "title": "Test Dated Scholarship",
            "provider": "Example Trust",
            "type": "private",
            "country": "India",
            "award_amount": "₹40,000/yr",
            "apply_start_date": "1 Aug 2026",
            "apply_end_date": "30 Nov 2026",
            "official_url": "https://example.org/dated",
            "description": "Scholarship with explicit start and end apply dates.",
        })
        self.assertEqual(code, 201)
        self.assertEqual(comm["scholarship"]["apply_start_date"], "1 Aug 2026")
        self.assertEqual(comm["scholarship"]["apply_end_date"], "30 Nov 2026")

        code, analytics = self._req("GET", "/api/analytics")
        self.assertEqual(code, 200)
        self.assertGreaterEqual(analytics["summary"]["active_now"], 1)
        self.assertGreaterEqual(analytics["summary"]["total_profiles"], 1)
        self.assertGreaterEqual(analytics["summary"]["total_users"], 1)
        self.assertGreaterEqual(analytics["summary"]["total_matches"], 1)
        # Ensure email is masked and no password hash is returned
        raw_text = json.dumps(analytics)
        self.assertNotIn("aarav.patel@example.com", raw_text)
        self.assertNotIn("password_hash", raw_text)
        self.assertNotIn("password_salt", raw_text)
        self.assertEqual(analytics["recent_profiles"][0]["pct_10"], "92")
        self.assertEqual(analytics["recent_profiles"][0]["pct_12"], "88")

    def test_official_dates_coverage_and_status_badges(self) -> None:
        from backend.date_sync import OFFICIAL_DATES, compute_deadline_status
        from datetime import datetime, timezone

        ref = datetime(2026, 12, 24, tzinfo=timezone.utc)
        self.assertEqual(compute_deadline_status("31 Dec 2026", ref)["code"], "closing_soon")
        self.assertEqual(compute_deadline_status("31 Jan 2027", ref)["code"], "open")
        self.assertEqual(compute_deadline_status("15 Dec 2026", ref)["code"], "closed")
        self.assertEqual(compute_deadline_status("Varies by CSR scheme", ref)["code"], "rolling")

        code, data = self._req("GET", "/api/scholarships")
        self.assertEqual(code, 200)
        missing = [s["id"] for s in data["scholarships"] if s["id"] not in OFFICIAL_DATES]
        self.assertEqual(missing, [], f"Scholarships missing OFFICIAL_DATES entry: {missing}")
        for s in data["scholarships"]:
            self.assertIn("deadline_status", s)
            self.assertTrue(s["dates_source"])
            self.assertNotIn("verify exact date", s["apply_end_date"].lower())


if __name__ == "__main__":
    unittest.main()
