# [Scholarship Finder](https://rohitbuild.github.io/scholarship-finder/)

**Live Website:** [Scholarship Finder](https://rohitbuild.github.io/scholarship-finder/)  
**Source Code:** [Scholarship Finder (GitHub)](https://github.com/rohitbuild/scholarship-finder)

---

## The Problem

Millions of students miss out on scholarships they legally qualify for because:
1. Schemes are scattered across dozens of disconnected Central portals (`NSP`, `AICTE`, `UGC`, `INSPIRE`), **36 separate Indian State & UT portals**, corporate CSR sites, and NGO platforms.
2. Eligibility rules (domicile, caste/category, family income ceiling, Class 10/12 percentage, stream, gender, hosteler status, age limits) are buried inside long PDF notices.
3. Students rarely know the **exact starting date and official last date to apply**, or keep track of what they already searched and which documents are ready.

---

## The Solution

**Scholarship Finder** puts every major scholarship and official portal into one clean, Buddy4Study-style platform:
1. **Profile-First Eligibility Engine:** Students build their complete student profile once (domicile, **DD/MM/YYYY Date of Birth**, standard, **10th & 12th %**, category, income, DBT readiness) and immediately see eligibility across **105+ verified Central, State, Private/CSR & International scholarships** — with rule-by-rule pass/warn/fail checks.
2. **All 58 Official Portals in One Place:** Direct verified links to NSP, AICTE, UGC, DST INSPIRE, `myScheme.gov.in`, ISTI, **all 28 Indian States & 8 UTs**, Buddy4Study, Vidyasaarathi, FFE, and major global portals (`Chevening`, `Rhodes`, `Fulbright`, `DAAD`, `MEXT`, `Erasmus+`, `Knight-Hennessy`).
3. **Multi-Source Discovery:** Search across **Buddy4Study**, **Vidyasaarathi**, **NSP**, **myScheme**, **ISTI**, private CSR sites, and Google (with optional Google Custom Search API / SerpAPI keys in `.env`).
4. **Verified 2026–27 Deadlines & Reminders:** Every card displays **Starting Date**, **Official Last Date**, live status (`Open` / `Closing Soon` / `Closed` / `Rolling`), source portal citation, live HTML date checking, and `.ics` calendar export.
5. **Search History, Compare & Document Vault:** Track past eligibility & web searches (`↻ Search Again`), toggle Grid/Table view, compare up to 3 schemes side-by-side, save bookmarks/profiles, and monitor an 8-document readiness ring.

---

## More Details

- **Dual-Mode Deployment:** Runs as a **zero-dependency Python + SQLite full-stack app** (`python app.py` or `start.bat` on Windows, `render.yaml` on Render.com) **and** runs standalone on **GitHub Pages** using pre-exported static JSON feeds (`frontend/data/*.json`).
- **Open Scholarship Feed API:** Exposes `GET /api/feed.json` alongside full REST endpoints for matching, history, analytics, live date sync, bookmarks, and salted-`scrypt` accounts.
- **Run Locally:**
  ```bash
  git clone https://github.com/rohitbuild/scholarship-finder.git
  cd scholarship-finder
  python app.py
  ```
- **Run Tests:**
  ```bash
  python -m unittest discover -s tests -v
  ```

---

## Disclaimer & License

Always confirm final eligibility criteria and closing dates directly on the linked official portal before applying. Government scholarship applications are free.  
Licensed under the **MIT License** — see [LICENSE](LICENSE).
