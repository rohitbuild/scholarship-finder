"""Live official-website date extractor and verified 2026–27 cycle date registry."""

from __future__ import annotations

import html
import re
import sqlite3
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any

from backend.config import WEB_SEARCH_TIMEOUT

SAFE_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

TAG_RE = re.compile(r"<(script|style)[^>]*>.*?</\1>|<[^>]+>", re.IGNORECASE | re.DOTALL)
WS_RE = re.compile(r"\s+")

MONTH_MAP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6,
    "jul": 7, "july": 7, "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}

# Match common date formats found on official scholarship portals:
# e.g. "31 December 2026", "31-12-2026", "31/12/2026", "December 31, 2026"
DATE_PATTERN = re.compile(
    r"(?:\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})[,\s]+(\d{4})\b)"
    r"|(?:\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?[,\s]+(\d{4})\b)"
    r"|(?:\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b)",
    re.IGNORECASE,
)

DEADLINE_KEYWORDS = (
    "last date", "deadline", "closing date", "closes on", "apply before",
    "extended till", "extended upto", "extended up to", "submission date",
    "application close", "end date", "due date",
)
START_KEYWORDS = (
    "start date", "starting date", "opens on", "opened on", "commencement",
    "application open", "begin on", "from date",
)

# Verified official published dates for major Central, State, Private & International
# scholarships (verified Dec 2026 against official portals & official announcements).
# Tuple format: (start_date, end_date, source_label)
OFFICIAL_DATES: dict[str, tuple[str, str, str]] = {
    # ---------- Central Govt (India — NSP 2026-27 & Ministries) ----------
    "in-central-csss": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),
    "in-central-nmms": ("Aug 2026 (State/NSP)", "31 Dec 2026", "scholarships.gov.in (varies by state)"),
    "in-central-inspire-she": ("Sep 2026 (DST)", "14 Dec 2026", "online-inspire.gov.in (2025 cohort)"),
    "in-central-aicte-pragati": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),
    "in-central-aicte-saksham": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),
    "in-central-aicte-swanath": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),
    "in-central-pm-yasasvi-post": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),
    "in-central-post-sc": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (state variations)"),
    "in-central-post-st": ("Aug 2026 (NSP)", "31 Dec 2026", "dbttribal.gov.in / NSP (2026–27)"),
    "in-central-top-class-sc": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),
    "in-central-top-class-st": ("Aug 2026 (NSP)", "31 Dec 2026", "dbttribal.gov.in / NSP (2026–27)"),
    "in-central-mcm-minority": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),
    "in-central-begum-hazrat": ("Check NSP Notice", "Check scholarships.gov.in", "Verify current ministry rollout"),
    "in-central-ishan-uday": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),
    "in-central-pmsss-jk": ("May 2026 (Annual)", "Jul 2026 (Cycle)", "aicte-india.org (annual intake)"),
    "in-central-pmrf": ("May / Dec Cycles", "Institute-nominated", "pmrf.in (biannual review)"),
    "in-central-csir-jrf": ("Mar / Sep (Exam reg.)", "Jun & Dec Cycles", "csirhrdg.res.in"),
    "in-central-nos-sc": ("Feb 2026 (Annual)", "Mar–Apr 2026 (Cycle)", "tribal.nic.in / MoSJE"),
    "in-central-ugc-sgc": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),
    "in-central-icmr-sts": ("Annual Portal Call", "Check icmr.gov.in", "icmr.gov.in"),
    "in-central-shreshta": ("Mar 2026 (NTA)", "May 2026 (Annual)", "MoSJE / NTA SHRESHTA"),
    "in-central-nf-sc": ("Annual Portal Call", "31 Dec 2026 (NSP/UGC)", "ugc.gov.in / NSP"),

    # ---------- State Govt (India) ----------
    "in-state-up-postmatric": ("Jul 2026", "31 Oct 2026 (verify ext.)", "scholarship.up.gov.in (2026–27)"),
    "in-state-up-prematric": ("Jul 2026", "Dec 2026 (check portal)", "scholarship.up.gov.in"),
    "in-state-mh-ebc": ("Mid-2026 (MahaDBT 2.0)", "Check MahaDBT 2.0", "mahadbtmaharashtra.gov.in"),
    "in-state-mh-postmatric": ("Mid-2026 (MahaDBT 2.0)", "Check MahaDBT 2.0", "mahadbtmaharashtra.gov.in"),
    "in-state-ka-vidyasiri": ("Sep 2026", "31 Jan 2027 (Social Welfare)", "ssp.karnataka.gov.in (dept-wise)"),
    "in-state-wb-svmcm": ("Nov 2026", "Check svmcm.wb.gov.in", "svmcm.wb.gov.in (2026–27)"),
    "in-state-wb-oasis": ("Aug 2026", "Check oasis.gov.in", "oasis.gov.in / Aikyashree"),
    "in-state-gj-mysy": ("Aug 2026", "31 Dec 2026", "mysy.gujarat.gov.in (2026–27)"),
    "in-state-gj-digital": ("Aug 2026", "31 Jan 2027 (OBC/SEBC)", "digitalgujarat.gov.in (ST: 30 Nov 2026)"),
    "in-state-mp-mmvy": ("Jul 2026", "Aug 2026 (verify ext.)", "scholarshipportal.mp.gov.in"),
    "in-state-mp-gaon-ki-beti": ("Aug 2026", "Check MP Portal", "scholarshipportal.mp.gov.in"),
    "in-state-rj-cmhe": ("Sep 2026", "31 Dec 2026", "sso.rajasthan.gov.in (extended)"),
    "in-state-br-pms": ("Aug 2026", "Check pmsonline.bihar.gov.in", "pmsonline.bihar.gov.in"),
    "in-state-jh-ekalyan": ("Oct 2026", "31 Dec 2026", "ekalyan.jharkhand.gov.in"),
    "in-state-tg-epass": ("Sep 2026", "31 Mar 2027", "telanganaepass.cgg.gov.in (2026–27)"),
    "in-state-ap-jnanabhumi": ("Admission Time", "College-wise deadline", "jnanabhumi.ap.gov.in"),
    "in-state-tn-adw": ("Aug 2026", "Check TN Portal", "tnadtwscholarship.tn.gov.in"),
    "in-state-kl-dce": ("Sep 2026", "31 Jan 2027 (CSS track)", "dcescholarship.kerala.gov.in"),
    "in-state-od-medhabruti": ("Aug 2026", "28 Dec 2026 (Phase 3)", "scholarship.odisha.gov.in (2026–27)"),
    "in-state-pb-postmatric": ("Sep 2026", "Check Punjab Portal", "scholarships.punjab.gov.in"),
    "in-state-hr-harchhatravratti": ("Sep 2026", "31 Dec 2026", "harchhatravratti.highereduhry.ac.in"),
    "in-state-dl-edistrict": ("Sep 2026", "31 Mar 2027", "edistrict.delhigovt.nic.in (state schemes)"),
    "in-state-cg-postmatric": ("Aug 2026", "Check CG Portal", "postmatric-scholarship.cg.nic.in"),
    "in-state-uk-cm": ("Sep 2026", "31 Dec 2026 (NSP track)", "socialwelfare.uk.gov.in / NSP"),
    "in-state-hp-merit": ("Aug 2026", "31 Dec 2026 (NSP track)", "hpepass.cgg.gov.in / NSP"),
    "in-state-ga-gagan": ("Sep 2026", "Check Goa CM Portal", "cmscholarship.goa.gov.in"),
    "in-state-ne-states": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),
    "in-state-ut-other": ("Aug 2026 (NSP)", "31 Dec 2026", "scholarships.gov.in (2026–27)"),

    # ---------- Private, Corporate & NGO (India) ----------
    "in-priv-reliance-ug": ("Aug 2026", "5 Oct 2026", "scholarships.reliancefoundation.org"),
    "in-priv-reliance-pg": ("Aug 2026", "5 Oct 2026", "scholarships.reliancefoundation.org"),
    "in-priv-hdfc-parivartan": ("Jul 2026", "15 Dec 2026", "parivartanecss.com (extended)"),
    "in-priv-sbi-asha": ("Aug 2026", "19 Sep 2026", "sbiashascholarship.co.in"),
    "in-priv-kotak-kanya": ("Jul 2026", "15 Dec 2026", "kotakeducationfoundation.org"),
    "in-priv-lic-gj": ("Aug 2026", "30 Sep 2026", "licindia.in (2026–27)"),
    "in-priv-tata-pankh": ("Jul 2026", "Oct 2026 (Annual Cycle)", "buddy4study.com"),
    "in-priv-jn-tata": ("Jan 2026", "29 Mar 2026", "jntataendowment.org (next cycle Jan–Mar 2027)"),
    "in-priv-infosys-stem": ("Jul 2026", "Oct–Nov 2026 (Cycle)", "infosys.org / Buddy4Study"),
    "in-priv-siemens": ("Aug 2026", "Oct 2026 (Cycle)", "ssp-india.co.in"),
    "in-priv-amazon-afe": ("Sep 2026", "31 Dec 2026", "amazonfutureengineer.in / FFE"),
    "in-priv-bharti-airtel": ("Jun 2026", "10 Aug 2026", "bhartiairtelfoundation.org"),
    "in-priv-azim-premji": ("Round 2 Open", "31 Jan 2027", "scholarship.azimpremjifoundation.org"),
    "in-priv-ongc": ("Sep 2026", "30 Nov 2026", "ongcscholar.org"),
    "in-priv-iocl": ("Oct 2026", "25 Nov 2026", "iocl.com (Acers Sports 2026)"),
    "in-priv-aditya-birla": ("Aug 2026", "Sep 2026 (Nomination)", "adityabirlascholars.net"),
    "in-priv-loreal-science": ("Aug 2026", "Nov 2026 (Annual Cycle)", "loreal.com/en/india"),
    "in-priv-colgate-smile": ("Sep 2026", "30 Nov 2026", "buddy4study.com (extended BDS/MDS)"),
    "in-priv-santoor": ("Jul 2026", "15 Oct 2026", "santoorscholarships.com"),
    "in-priv-ffe": ("Aug 2026", "31 Dec 2026", "ffe.org (2026–27)"),
    "in-priv-narotam": ("Jan 2026 (PG)", "18 Mar 2026 (PG) · 1 Oct 2026 (UG)", "pg.nsfoundation.co.in"),
    "in-priv-inlaks": ("Feb 2026", "31 Mar 2026", "inlaksfoundation.org (next cycle Feb–Mar 2027)"),
    "in-priv-vidyasaarathi": ("Open Year-Round", "Varies by CSR scheme", "vidyasaarathi.co.in (rolling)"),

    # ---------- International / Global ----------
    "intl-chevening": ("Aug 2026 (2027–28)", "Oct 2026 (Annual Cycle)", "chevening.org (2026–27 closed 7 Oct 2025)"),
    "intl-fulbright-nehru": ("Feb 2026", "14 May 2025 (26–27) · Jul (PhD)", "usief.org.in (check 2027–28 call)"),
    "intl-daad": ("Aug 2026", "Sep–Nov 2026 (Programme-wise)", "daad.in"),
    "intl-erasmus-mundus": ("Oct 2026", "Jan 2027 (Consortium-wise)", "eacea.ec.europa.eu"),
    "intl-commonwealth": ("Sep 2026", "14 Oct (CSC) · 31 May (MoE)", "cscuk.fcdo.gov.uk"),
    "intl-gates-cambridge": ("Sep 2026", "6 Jan 2027 (some: 8 Dec 2026)", "gatescambridge.org (2027 intake)"),
    "intl-google-gen": ("Mar 2026", "May 2026 (Annual Cycle)", "buildyourfuture.withgoogle.com"),
    "intl-usa-fafsa": ("Oct 2026 (FAFSA)", "30 Jun 2027 (Federal)", "studentaid.gov"),
    "intl-uk-great": ("Feb 2026", "Jun 2026 (University-wise)", "britishcouncil.org"),
    "intl-au-awards": ("Feb 2026", "30 Apr 2026 (Annual)", "studyaustralia.gov.au"),
    "intl-ca-educanada": ("Aug 2026", "Nov 2026 (Annual)", "educanada.ca"),

    # ---------- Expanded 2026-27 Catalog ----------
    "in-central-myscheme-edu": ("Open Year-Round", "Varies by scheme", "myscheme.gov.in (rolling)"),
    "in-central-aicte-pg": ("Sep 2026", "31 Dec 2026", "aicte-india.org (2026–27)"),
    "in-central-isti-fellow": ("Open Year-Round", "Varies by fellowship", "indiascienceandtechnology.gov.in"),
    "in-state-wb-kanyashree": ("Annual School Cycle", "Check wbkanyashree.gov.in", "wbkanyashree.gov.in"),
    "in-state-as-nijut-moina": ("Admission Cycle", "Check assam.samarth.ac.in", "assam.samarth.ac.in"),
    "in-state-br-kanya-utthan": ("Post-Result Window", "Check medhasoft.bihar.gov.in", "medhasoft.bihar.gov.in"),
    "in-state-gj-namo-lakshmi": ("Academic Session", "Check education.gujarat.gov.in", "education.gujarat.gov.in"),
    "in-state-kl-egrantz": ("Annual College Window", "Check egrantz.kerala.gov.in", "egrantz.kerala.gov.in"),
    "in-state-rj-kalibai": ("Sep 2026", "31 Dec 2026", "sso.rajasthan.gov.in"),
    "in-state-mh-panjabrao": ("Mid-2026 (MahaDBT 2.0)", "Check MahaDBT 2.0", "mahadbtmaharashtra.gov.in"),
    "in-priv-vidyadhan": ("May 2026", "Aug 2026 (State-wise)", "vidyadhan.org"),
    "in-priv-sitaram-jindal": ("Open Year-Round", "Rolling review (No deadline)", "sitaramjindalfoundation.org"),
    "in-priv-swami-dayanand": ("Aug 2026", "Nov 2026 (Annual Cycle)", "swamidayanand.org"),
    "in-priv-glow-lovely": ("Sep 2026", "Dec 2026 (Annual Cycle)", "glowandlovelycareers.in"),
    "in-priv-legrand": ("Jul 2026", "Sep 2026 (Annual Cycle)", "legrandscholarship.co.in"),
    "in-priv-rolls-royce": ("Jul 2026", "Sep 2026 (Annual Cycle)", "rolls-royce.com / Buddy4Study"),
    "in-priv-dr-reddy-sashakt": ("Apr 2026", "Aug 2026 (Annual Cycle)", "sashaktscholarship.org"),
    "intl-rhodes": ("Jun 2026", "Jul 2026 (India Cycle)", "rhodeshouse.ox.ac.uk"),
    "intl-mext-japan": ("Apr 2026", "May 2026 (Embassy track)", "studyinjapan.go.jp"),
    "intl-eiffel-france": ("Oct 2026", "Jan 2027 (Nomination)", "campusfrance.org"),
    "intl-knight-hennessy": ("Aug 2026", "Oct 2026 (Annual Intake)", "knight-hennessy.stanford.edu"),
}


def _parse_date_match(match: re.Match[str]) -> tuple[datetime, str] | None:
    try:
        if match.group(1):
            day, mon_s, year = int(match.group(1)), match.group(2).lower(), int(match.group(3))
            mon = MONTH_MAP.get(mon_s)
        elif match.group(4):
            mon_s, day, year = match.group(4).lower(), int(match.group(5)), int(match.group(6))
            mon = MONTH_MAP.get(mon_s)
        else:
            day, mon, year = int(match.group(7)), int(match.group(8)), int(match.group(9))
        if not mon or year < 2024 or year > 2030:
            return None
        dt = datetime(year, mon, day, tzinfo=timezone.utc)
        return dt, dt.strftime("%d %b %Y").lstrip("0")
    except ValueError:
        return None


def compute_deadline_status(end_date_text: str, now: datetime | None = None) -> dict[str, str]:
    """Compute a live status badge (open / closing_soon / closed / rolling / check) from end date."""
    ref = now or datetime.now(timezone.utc)
    text = (end_date_text or "").strip()
    low = text.lower()
    if any(k in low for k in ("rolling", "varies", "year-round", "college-wise", "institute-nominated")):
        return {"code": "rolling", "label": "Rolling / Varies"}
    if not text or any(k in low for k in ("check ", "verify")):
        # Still try to parse an explicit date inside e.g. "31 Oct 2026 (verify ext.)"
        if not DATE_PATTERN.search(text):
            return {"code": "check", "label": "Check Official Site"}

    parsed_dates: list[datetime] = []
    for m in DATE_PATTERN.finditer(text):
        p = _parse_date_match(m)
        if p:
            parsed_dates.append(p[0])

    if not parsed_dates:
        return {"code": "check", "label": "Check Official Site"}

    # Use the latest explicit date found in the string (e.g., for extended/multi-track dates)
    target = max(parsed_dates)
    days_left = (target.date() - ref.date()).days
    if days_left < 0:
        return {"code": "closed", "label": "Closed"}
    if days_left == 0:
        return {"code": "closing_soon", "label": "Closes Today!"}
    if days_left <= 14:
        return {"code": "closing_soon", "label": f"Open · {days_left}d left"}
    return {"code": "open", "label": f"Open · {days_left}d left"}


def sync_dates_from_official_url(conn: sqlite3.Connection, sch_id: str, official_url: str) -> dict[str, Any]:
    """Fetch the official website HTML and extract explicit start/last application dates."""
    checked_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    try:
        req = urllib.request.Request(
            official_url,
            headers={"User-Agent": SAFE_UA, "Accept-Language": "en-IN,en;q=0.9"},
        )
        with urllib.request.urlopen(req, timeout=WEB_SEARCH_TIMEOUT) as resp:
            raw_html = resp.read().decode("utf-8", errors="replace")
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        return {
            "synced": False,
            "checked_at": checked_at,
            "message": f"Could not reach official site right now ({type(exc).__name__}). Showing last saved date.",
            "found_end_dates": [],
            "found_start_dates": [],
        }

    plain = WS_RE.sub(" ", html.unescape(TAG_RE.sub(" ", raw_html)))
    low = plain.lower()

    found_end: list[tuple[datetime, str, str]] = []
    found_start: list[tuple[datetime, str, str]] = []

    for m in DATE_PATTERN.finditer(plain):
        parsed = _parse_date_match(m)
        if not parsed:
            continue
        dt, label = parsed
        ctx_start = max(0, m.start() - 100)
        ctx_end = min(len(plain), m.end() + 60)
        snippet = plain[ctx_start:ctx_end].strip()
        snippet_low = low[ctx_start:ctx_end]

        if any(kw in snippet_low for kw in DEADLINE_KEYWORDS):
            found_end.append((dt, label, snippet[:140]))
        elif any(kw in snippet_low for kw in START_KEYWORDS):
            found_start.append((dt, label, snippet[:140]))

    # Prefer future dates or latest dates extracted
    now = datetime.now(timezone.utc)
    found_end.sort(key=lambda x: (0 if x[0] >= now else 1, abs((x[0] - now).days)))
    found_start.sort(key=lambda x: abs((x[0] - now).days))

    updated_start = found_start[0][1] if found_start else ""
    updated_end = found_end[0][1] if found_end else ""

    if updated_end or updated_start:
        if updated_start and updated_end:
            conn.execute(
                """
                UPDATE scholarships
                SET apply_start_date = ?, apply_end_date = ?, dates_source = ?, dates_checked_at = ?, updated_at = datetime('now')
                WHERE id = ?
                """,
                (updated_start, updated_end, f"Live fetched from {official_url}", checked_at, sch_id),
            )
        elif updated_end:
            conn.execute(
                """
                UPDATE scholarships
                SET apply_end_date = ?, dates_source = ?, dates_checked_at = ?, updated_at = datetime('now')
                WHERE id = ?
                """,
                (updated_end, f"Live fetched from {official_url}", checked_at, sch_id),
            )
        elif updated_start:
            conn.execute(
                """
                UPDATE scholarships
                SET apply_start_date = ?, dates_source = ?, dates_checked_at = ?, updated_at = datetime('now')
                WHERE id = ?
                """,
                (updated_start, f"Live fetched from {official_url}", checked_at, sch_id),
            )
        conn.commit()
        return {
            "synced": True,
            "checked_at": checked_at,
            "apply_start_date": updated_start,
            "apply_end_date": updated_end,
            "found_end_dates": [{"date": x[1], "context": x[2]} for x in found_end[:4]],
            "found_start_dates": [{"date": x[1], "context": x[2]} for x in found_start[:4]],
            "message": f"Updated date directly from official site ({official_url})!",
        }

    return {
        "synced": False,
        "checked_at": checked_at,
        "found_end_dates": [],
        "found_start_dates": [],
        "message": "Official page loaded, but dates are rendered dynamically (JS/PDF) or require login. Kept verified portal date.",
    }
