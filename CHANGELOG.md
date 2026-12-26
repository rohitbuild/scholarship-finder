# Changelog

## 2026-12-26 — v2.0.0 (Buddy4Study UI, Profile-First Gate, DOB Fix & GitHub Pages)
- Redesigned UI inspired by Buddy4Study (Royal Blue `#1A56DB`, Action Orange `#F97316`, provider monogram badges, category tiles, state quick strip).
- Added mandatory profile-first onboarding gate before unlocking the full discovery portal.
- Fixed Date of Birth input bug by replacing native `<input type="date">` re-renders with a validated 3-part `DD / Month / YYYY` selector and in-place age badge.
- Expanded database to **105 verified scholarships** (all with 2026–27 `OFFICIAL_DATES`) and **58 official portals** (adding Buddy4Study, Vidyasaarathi, myScheme.gov.in, ISTI, Kanyashree, Nijut Moina, Vidyadhan, Sitaram Jindal, Rhodes, MEXT, Eiffel, Knight-Hennessy, and more).
- Added multi-source discovery filter chips (`buddy4study`, `vidyasaarathi`, `nsp`, `myscheme`, `isti`, `private`, `international`) and open `GET /api/feed.json`.
- Added dual-mode GitHub Pages static deployment (`frontend/data/*.json` + client-side matcher + `localStorage`) so the live site runs at `https://rohitbuild.github.io/scholarship-finder/`.

## 2026-12-25 — v1.5 (3D Interactive, History & Timeline)
- Added 3D Canvas particle constellation, floating CSS `preserve-3d` hero card stage, glare hover tilt, rolling counters, and scroll-reveal animations (`frontend/js/fx3d.js`).
- Added persisted personal Search History (`match_logs.profile_json` + `web_search_logs`) with `#history` view, `↻ Search Again`, and clear/delete controls.
- Added chronological Official Deadline Timeline (`#deadlines`) with one-click `.ics` Calendar download.
- Added Document Readiness Vault with SVG completion ring inside `#saved` and Estimated Annual Funding banner inside Results.
- Added GitHub Actions CI, issue/PR templates, and full module documentation.

## 2026-12-24 — v1.0 (Initial Launch)
- Built zero-dependency Python REST API + SQLite database + 84 verified scholarships + 52 official portals (all 36 Indian States/UTs).
- Added NSP-style 5-step eligibility wizard, official 2026–27 dates + live site date checker, production Auth modal, Table/Grid toggle, Side-by-Side Compare, `Ctrl+K` quick search, and live Analytics dashboard.
