"""Live Web & Google Search discovery engine with caching and smart query builder.

Provider priority:
1. Google Programmable Search JSON API (if GOOGLE_API_KEY + GOOGLE_CSE_ID set)
2. SerpAPI Google Search (if SERPAPI_KEY set)
3. DuckDuckGo Lite/HTML live web search (zero-config fallback when internet is available)
4. Always returns tailored direct Google Search links covering Central, State, Private,
   NGO, and International scholarships so every student can explore the entire web.
"""

from __future__ import annotations

import hashlib
import html
import json
import re
import sqlite3
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from backend.config import (
    ALLOW_PUBLIC_WEB_FALLBACK,
    GOOGLE_API_KEY,
    GOOGLE_CSE_ID,
    SEARCH_CACHE_TTL,
    SERPAPI_KEY,
    WEB_SEARCH_TIMEOUT,
)
from backend.matcher import LEVEL_LABELS

TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")
DDG_LINK_RE = re.compile(
    r'<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>(.*?)</a>',
    re.IGNORECASE | re.DOTALL,
)
DDG_SNIPPET_RE = re.compile(
    r'class="[^"]*result__snippet[^"]*"[^>]*>(.*?)</(?:a|div)>',
    re.IGNORECASE | re.DOTALL,
)
SAFE_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)


def _clean_text(raw: str) -> str:
    return WS_RE.sub(" ", html.unescape(TAG_RE.sub(" ", raw))).strip()


def _google_url(query: str) -> str:
    return f"https://www.google.com/search?q={urllib.parse.quote_plus(query)}"


def _normalize_url(url: str) -> str:
    if not url:
        return ""
    # Unwrap DuckDuckGo redirect links (?uddg=...)
    if "duckduckgo.com/l/?" in url:
        parsed = urllib.parse.urlparse(url)
        uddg = urllib.parse.parse_qs(parsed.query).get("uddg", [""])[0]
        if uddg:
            url = urllib.parse.unquote(uddg)
    if url.startswith("//"):
        url = "https:" + url
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return ""
    return url


def _domain_of(url: str) -> str:
    try:
        host = urllib.parse.urlparse(url).netloc.lower()
        return host[4:] if host.startswith("www.") else host
    except ValueError:
        return ""


def _classify_result(url: str, title: str, snippet: str) -> str:
    host = _domain_of(url)
    text = f"{title} {snippet}".lower()
    if any(t in host for t in (".gov.in", ".nic.in", "scholarships.gov.in", "studentaid.gov", "gov.uk", "canada.ca", "gov.au")):
        if any(s in text for s in ("state ", "up ", "mahadbt", "ssp ", "ekalyan", "oasis", "digital gujarat", "jnanabhumi", "epass")):
            return "state"
        return "central"
    if any(t in host for t in ("chevening", "daad", "fulbright", "erasmus", "gatescambridge", "cscuk", "studyaustralia", "educanada")):
        return "international"
    return "private"


def build_google_search_links(profile: dict[str, Any], custom_query: str = "") -> list[dict[str, str]]:
    """Generate focused one-click Google Search links tailored to the student's profile."""
    country = str(profile.get("country") or "India").strip()
    state = str(profile.get("state") or "").strip()
    level_key = str(profile.get("level") or "").strip()
    level_short = LEVEL_LABELS.get(level_key, level_key).split(" (")[0] if level_key else "students"
    stream = str(profile.get("stream") or "").strip()
    category = str(profile.get("category") or "").strip()
    gender = str(profile.get("gender") or "").strip()

    state_part = state if state and state != "All" else ""
    cat_part = category if category and category != "General" else ""
    stream_part = stream if stream and stream not in {"Any", "General"} else ""
    gender_part = "for girls women" if gender == "Female" else ""

    if custom_query.strip():
        q = custom_query.strip()
        return [
            {
                "label": f'Google: "{q}"',
                "category": "All Web",
                "query": q,
                "url": _google_url(q),
                "description": "Search every scholarship result matching your exact query on Google.",
            },
            {
                "label": "Official Government Portals Only",
                "category": "Central / State",
                "query": f"{q} site:gov.in OR site:nic.in OR site:gov",
                "url": _google_url(f"{q} site:gov.in OR site:nic.in OR site:gov"),
                "description": "Filter Google strictly to verified government scholarship portals.",
            },
            {
                "label": "Private, Corporate & NGO Grants",
                "category": "Private / NGO",
                "query": f"{q} private corporate foundation NGO apply",
                "url": _google_url(f"{q} private corporate foundation NGO apply"),
                "description": "Surface CSR, trust, foundation, and private scholarships across Google.",
            },
        ]

    packs: list[dict[str, str]] = []
    if country == "India":
        central_q = " ".join(p for p in [level_short, cat_part, stream_part, "scholarship India official apply site:scholarships.gov.in OR site:gov.in"] if p)
        packs.append({
            "label": "Central Government Schemes",
            "category": "Central Govt",
            "query": central_q,
            "url": _google_url(central_q),
            "description": "NSP, AICTE, UGC, DST INSPIRE, and Ministry scholarships matching your profile.",
        })

        state_q = " ".join(p for p in [state_part or "India", level_short, cat_part, "state scholarship portal official apply"] if p)
        packs.append({
            "label": f"{state_part + ' ' if state_part else ''}State Government Scholarships",
            "category": "State Govt",
            "query": state_q,
            "url": _google_url(state_q),
            "description": "Official state welfare portal schemes, fee reimbursements, and merit grants.",
        })

        private_q = " ".join(p for p in ["private corporate scholarship India", level_short, stream_part, gender_part, cat_part, "apply online"] if p)
        packs.append({
            "label": "Private & Corporate CSR Scholarships",
            "category": "Private / NGO",
            "query": private_q,
            "url": _google_url(private_q),
            "description": "Reliance, HDFC, Tata, Kotak, SBI, Infosys, Siemens, and newly launched CSR schemes.",
        })

        agg_q = " ".join(p for p in [level_short, stream_part, cat_part, gender_part, "scholarship site:buddy4study.com OR site:vidyasaarathi.co.in OR site:scholarships.gov.in"] if p)
        packs.append({
            "label": "Aggregators (Buddy4Study & Vidyasaarathi)",
            "category": "Aggregators",
            "query": agg_q,
            "url": _google_url(agg_q),
            "description": "Search top trusted Indian scholarship aggregators in one click.",
        })

        ngo_q = " ".join(p for p in ["NGO trust foundation scholarship India", state_part, level_short, cat_part, "apply"] if p)
        packs.append({
            "label": "NGOs, Trusts & Community Scholarships",
            "category": "NGO / Trust",
            "query": ngo_q,
            "url": _google_url(ngo_q),
            "description": "Local community trusts, charitable foundations, and merit-cum-means grants.",
        })

        abroad_q = " ".join(p for p in ["fully funded international scholarship for Indian students", level_short, stream_part] if p)
        packs.append({
            "label": "Study Abroad & Global Fellowships",
            "category": "International",
            "query": abroad_q,
            "url": _google_url(abroad_q),
            "description": "Chevening, Fulbright, DAAD, Erasmus Mundus, Commonwealth, and university awards.",
        })
    else:
        gov_q = " ".join(p for p in [country, state_part, level_short, stream_part, "government scholarship official apply"] if p)
        packs.append({
            "label": f"{country} Government Scholarships & Aid",
            "category": "Government",
            "query": gov_q,
            "url": _google_url(gov_q),
            "description": "Official national and regional public financial aid programmes.",
        })
        priv_q = " ".join(p for p in [country, level_short, stream_part, gender_part, "private scholarship foundation apply"] if p)
        packs.append({
            "label": "Private & Foundation Scholarships",
            "category": "Private / NGO",
            "query": priv_q,
            "url": _google_url(priv_q),
            "description": "Corporate, non-profit, and university-sponsored private awards.",
        })
        intl_q = " ".join(p for p in ["fully funded international scholarship", country, level_short, stream_part] if p)
        packs.append({
            "label": "Global & Exchange Fellowships",
            "category": "International",
            "query": intl_q,
            "url": _google_url(intl_q),
            "description": "Cross-border merit fellowships and fully funded degree scholarships.",
        })

    return packs


def _build_live_query(profile: dict[str, Any], custom_query: str = "") -> str:
    if custom_query.strip():
        return custom_query.strip()
    country = str(profile.get("country") or "India").strip()
    state = str(profile.get("state") or "").strip()
    level_key = str(profile.get("level") or "").strip()
    level_short = LEVEL_LABELS.get(level_key, "").split(" (")[0]
    stream = str(profile.get("stream") or "").strip()
    category = str(profile.get("category") or "").strip()
    parts = [
        "scholarship",
        level_short if level_short else "",
        stream if stream and stream not in {"Any", "General"} else "",
        category if category and category != "General" else "",
        state if state and state != "All" else "",
        country,
        "apply official",
    ]
    return " ".join(p for p in parts if p)


def _fetch_google_cse(query: str, limit: int = 10) -> list[dict[str, str]]:
    params = urllib.parse.urlencode({
        "key": GOOGLE_API_KEY,
        "cx": GOOGLE_CSE_ID,
        "q": query,
        "num": max(1, min(10, limit)),
    })
    req = urllib.request.Request(
        f"https://www.googleapis.com/customsearch/v1?{params}",
        headers={"User-Agent": SAFE_USER_AGENT},
    )
    with urllib.request.urlopen(req, timeout=WEB_SEARCH_TIMEOUT) as resp:
        payload = json.loads(resp.read().decode("utf-8", errors="replace"))
    results = []
    for item in payload.get("items", []):
        url = _normalize_url(item.get("link", ""))
        if not url:
            continue
        title = _clean_text(item.get("title", ""))
        snippet = _clean_text(item.get("snippet", ""))
        results.append({
            "title": title,
            "url": url,
            "domain": _domain_of(url),
            "snippet": snippet,
            "type": _classify_result(url, title, snippet),
            "source": "Google Search API",
        })
    return results


def _fetch_serpapi(query: str, limit: int = 10) -> list[dict[str, str]]:
    params = urllib.parse.urlencode({
        "engine": "google",
        "q": query,
        "api_key": SERPAPI_KEY,
        "num": max(1, min(10, limit)),
    })
    req = urllib.request.Request(
        f"https://serpapi.com/search.json?{params}",
        headers={"User-Agent": SAFE_USER_AGENT},
    )
    with urllib.request.urlopen(req, timeout=WEB_SEARCH_TIMEOUT) as resp:
        payload = json.loads(resp.read().decode("utf-8", errors="replace"))
    results = []
    for item in payload.get("organic_results", [])[:limit]:
        url = _normalize_url(item.get("link", ""))
        if not url:
            continue
        title = _clean_text(item.get("title", ""))
        snippet = _clean_text(item.get("snippet", ""))
        results.append({
            "title": title,
            "url": url,
            "domain": _domain_of(url),
            "snippet": snippet,
            "type": _classify_result(url, title, snippet),
            "source": "SerpAPI Google",
        })
    return results


def _fetch_ddg_html(query: str, limit: int = 10) -> list[dict[str, str]]:
    data = urllib.parse.urlencode({"q": query}).encode("utf-8")
    req = urllib.request.Request(
        "https://html.duckduckgo.com/html/",
        data=data,
        headers={
            "User-Agent": SAFE_USER_AGENT,
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept-Language": "en-IN,en;q=0.9",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=WEB_SEARCH_TIMEOUT) as resp:
        body = resp.read().decode("utf-8", errors="replace")

    links = DDG_LINK_RE.findall(body)
    snippets = DDG_SNIPPET_RE.findall(body)
    results: list[dict[str, str]] = []
    seen: set[str] = set()
    for idx, (raw_href, raw_title) in enumerate(links):
        url = _normalize_url(html.unescape(raw_href))
        if not url or url in seen:
            continue
        if "duckduckgo.com" in _domain_of(url):
            continue
        seen.add(url)
        title = _clean_text(raw_title)
        snippet = _clean_text(snippets[idx]) if idx < len(snippets) else ""
        if not title:
            continue
        results.append({
            "title": title,
            "url": url,
            "domain": _domain_of(url),
            "snippet": snippet,
            "type": _classify_result(url, title, snippet),
            "source": "Live Web Search",
        })
        if len(results) >= limit:
            break
    return results


def _apply_source_filter(query: str, source: str) -> str:
    src = (source or "all").strip().lower()
    mapping = {
        "buddy4study": "site:buddy4study.com",
        "vidyasaarathi": "site:vidyasaarathi.co.in",
        "nsp": "site:scholarships.gov.in",
        "myscheme": "site:myscheme.gov.in",
        "isti": "site:indiascienceandtechnology.gov.in",
        "gov": "site:gov.in OR site:nic.in",
        "private": "private corporate foundation CSR NGO apply",
        "international": "fully funded international scholarship fellowship apply",
        "ffe": "site:ffe.org",
    }
    clause = mapping.get(src, "")
    if not clause:
        return query
    return f"{query} {clause}".strip()


def discover_scholarships(
    conn: sqlite3.Connection,
    profile: dict[str, Any],
    custom_query: str = "",
    limit: int = 10,
    source: str = "all",
) -> dict[str, Any]:
    """Fetch live web/Google scholarship results with SQLite caching + Google search links."""
    base_query = _build_live_query(profile, custom_query)
    query = _apply_source_filter(base_query, source)
    google_links = build_google_search_links(profile, custom_query)
    # Add dedicated Buddy4Study, Vidyasaarathi, myScheme & ISTI one-click links
    if not any("myscheme.gov.in" in gl["query"] for gl in google_links):
        b4s_q = f"{base_query} site:buddy4study.com"
        vs_q = f"{base_query} site:vidyasaarathi.co.in"
        ms_q = f"{base_query} site:myscheme.gov.in"
        google_links.extend([
            {
                "label": "Buddy4Study Live Index",
                "category": "Buddy4Study",
                "query": b4s_q,
                "url": _google_url(b4s_q),
                "description": "Search active corporate, NGO & merit scholarships listed on Buddy4Study.",
            },
            {
                "label": "Vidyasaarathi CSR Index",
                "category": "Vidyasaarathi",
                "query": vs_q,
                "url": _google_url(vs_q),
                "description": "Discover Protean / corporate-funded scholarships on Vidyasaarathi.",
            },
            {
                "label": "myScheme Govt Portal",
                "category": "Govt Discovery",
                "query": ms_q,
                "url": _google_url(ms_q),
                "description": "Search verified Indian Central & State welfare schemes on myScheme.gov.in.",
            },
        ])
    provider_mode = (
        "google_cse"
        if (GOOGLE_API_KEY and GOOGLE_CSE_ID)
        else "serpapi"
        if SERPAPI_KEY
        else "live_web_fallback"
        if ALLOW_PUBLIC_WEB_FALLBACK
        else "links_only"
    )

    cache_key = hashlib.sha256(f"{provider_mode}|{query.lower()}|{limit}".encode("utf-8")).hexdigest()
    cached = conn.execute(
        "SELECT provider, payload_json, created_ts FROM search_cache WHERE cache_key = ?",
        (cache_key,),
    ).fetchone()
    if cached and (time.time() - float(cached["created_ts"])) < SEARCH_CACHE_TTL:
        return {
            "query": query,
            "provider": cached["provider"],
            "provider_mode": provider_mode,
            "cached": True,
            "results": json.loads(cached["payload_json"]),
            "google_links": google_links,
            "notice": _provider_notice(provider_mode, has_results=bool(json.loads(cached["payload_json"]))),
        }

    results: list[dict[str, str]] = []
    used_provider = "Google Search Links"
    error_note = ""

    try:
        if GOOGLE_API_KEY and GOOGLE_CSE_ID:
            used_provider = "Google Programmable Search API"
            results = _fetch_google_cse(query, limit)
        elif SERPAPI_KEY:
            used_provider = "SerpAPI Google Search"
            results = _fetch_serpapi(query, limit)
        elif ALLOW_PUBLIC_WEB_FALLBACK:
            used_provider = "Live Web Search (DuckDuckGo)"
            results = _fetch_ddg_html(query, limit)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
        error_note = f"Live web provider unreachable right now ({type(exc).__name__}). Direct Google Search links remain ready below."

    if results:
        conn.execute(
            """
            INSERT INTO search_cache (cache_key, provider, payload_json, created_ts)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
                provider = excluded.provider,
                payload_json = excluded.payload_json,
                created_ts = excluded.created_ts
            """,
            (cache_key, used_provider, json.dumps(results), time.time()),
        )
        conn.commit()

    notice = error_note or _provider_notice(provider_mode, has_results=bool(results))
    return {
        "query": query,
        "provider": used_provider,
        "provider_mode": provider_mode,
        "cached": False,
        "results": results,
        "google_links": google_links,
        "notice": notice,
        "google_api_configured": bool((GOOGLE_API_KEY and GOOGLE_CSE_ID) or SERPAPI_KEY),
    }


def _provider_notice(provider_mode: str, has_results: bool) -> str:
    if provider_mode == "google_cse":
        return "Showing live results from Google Programmable Search API." if has_results else "No live results returned from Google Search API. Try refining keywords or open the direct Google links below."
    if provider_mode == "serpapi":
        return "Showing live Google results via SerpAPI." if has_results else "No results returned from SerpAPI. Use the direct Google Search links below."
    if provider_mode == "live_web_fallback":
        if has_results:
            return "Showing live web results (no API key needed). Add GOOGLE_API_KEY + GOOGLE_CSE_ID in .env for official Google Custom Search API results."
        return "Live web search returned no results right now (may be blocked or rate-limited on this network). Use the tailored one-click Google Search links below or add a Google API key in .env."
    return "Direct Google Search mode is active. Add GOOGLE_API_KEY + GOOGLE_CSE_ID in .env to fetch live Google results directly inside this page."
