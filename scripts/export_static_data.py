"""Export verified SQLite scholarships, portals & options as static JSON for GitHub Pages."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.db import deserialize_portal, deserialize_scholarship, get_connection, init_db
from backend.matcher import CATEGORY_LABELS, LEVEL_LABELS, STREAM_LABELS
from backend.seed_data import COUNTRIES_AND_STATES

OUT_DIR = ROOT / "frontend" / "data"


def export_all() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    db_file = init_db(seed=True)
    conn = get_connection(db_file)
    try:
        scholarships = [
            deserialize_scholarship(r)
            for r in conn.execute(
                "SELECT * FROM scholarships ORDER BY is_featured DESC, type ASC, title ASC"
            ).fetchall()
        ]
        portals = [
            deserialize_portal(r)
            for r in conn.execute(
                "SELECT * FROM portals ORDER BY CASE region_type WHEN 'central' THEN 0 WHEN 'state' THEN 1 WHEN 'private' THEN 2 ELSE 3 END, state ASC, name ASC"
            ).fetchall()
        ]
    finally:
        conn.close()

    options = {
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
            {"value": "pwd", "label": "Differently-abled / PwD (>=40%)"},
            {"value": "single_parent", "label": "Single parent household"},
            {"value": "orphan", "label": "Orphan / ward of martyr"},
            {"value": "sports", "label": "State / National athlete"},
            {"value": "premier_institute", "label": "Top institute (IIT/NIT/IIM/AIIMS/NIRF)"},
        ],
    }

    (OUT_DIR / "scholarships.json").write_text(
        json.dumps(scholarships, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (OUT_DIR / "portals.json").write_text(
        json.dumps(portals, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (OUT_DIR / "options.json").write_text(
        json.dumps(options, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"Exported {len(scholarships)} scholarships, {len(portals)} portals, and options to {OUT_DIR}")


if __name__ == "__main__":
    export_all()
