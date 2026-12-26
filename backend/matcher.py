"""Rule-based eligibility matching and explainability engine."""

from __future__ import annotations

from typing import Any

# Approximate conversion rates for cross-currency income screening only.
INR_PER_CURRENCY = {
    "INR": 1.0,
    "USD": 84.0,
    "GBP": 106.0,
    "CAD": 61.0,
    "EUR": 91.0,
    "AUD": 55.0,
}

LEVEL_LABELS = {
    "class_1_8": "Class 1–8 (Primary / Middle)",
    "class_9_10": "Class 9–10 (Pre-Matric)",
    "class_11_12": "Class 11–12 (Higher Secondary)",
    "diploma_iti": "Diploma / ITI / Polytechnic",
    "ug": "Undergraduate (BA / BSc / BCom / BTech / MBBS)",
    "pg": "Postgraduate (MA / MSc / MCom / MTech / MBA)",
    "phd": "PhD / Research Fellowship",
    "postdoc": "Post-Doctoral",
}

STREAM_LABELS = {
    "Any": "Any Stream",
    "General": "General / All Subjects",
    "Engineering": "Engineering & Technology / CS",
    "Medical": "Medical / MBBS / Dentistry / Nursing",
    "Science": "Pure & Applied Sciences",
    "Commerce": "Commerce / Finance / Accounting",
    "Arts": "Arts / Humanities / Social Sciences",
    "Law": "Law / Legal Studies",
    "Management": "Management / MBA",
    "Agriculture": "Agriculture & Allied Sciences",
    "Education": "Education / B.Ed",
    "Design": "Design / Architecture / Fine Arts",
    "Sports": "Sports & Athletics",
}

CATEGORY_LABELS = {
    "General": "General / Unreserved",
    "OBC": "OBC (Other Backward Class)",
    "SC": "SC (Scheduled Caste)",
    "ST": "ST (Scheduled Tribe)",
    "EWS": "EWS / EBC (Economically Weaker)",
    "Minority": "Minority Community",
    "DNT": "DNT / NT / VJNT / SBC",
}


def _to_float(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        num = float(str(value).replace(",", "").strip())
        return num if num >= 0 else None
    except (ValueError, TypeError):
        return None


def _income_in_inr(profile: dict[str, Any]) -> float | None:
    raw = _to_float(profile.get("annual_income"))
    if raw is None:
        return None
    currency = str(profile.get("currency") or "INR").upper()
    rate = INR_PER_CURRENCY.get(currency, 1.0)
    return raw * rate


def _format_inr(amount: float) -> str:
    if amount >= 100_000:
        lakhs = amount / 100_000
        return f"₹{lakhs:g} lakh"
    return f"₹{int(amount):,}"


def evaluate_scholarship(scholarship: dict[str, Any], profile: dict[str, Any]) -> dict[str, Any] | None:
    """Evaluate one scholarship against a student profile and explain every criterion.

    Returns None only when the scheme is completely irrelevant (e.g., wrong state for a
    state-specific scheme or completely different domestic country).
    """
    country = str(profile.get("country") or "India").strip()
    state = str(profile.get("state") or "All").strip()
    level = str(profile.get("level") or "").strip()
    stream = str(profile.get("stream") or "Any").strip()
    category = str(profile.get("category") or "General").strip()
    minority_group = str(profile.get("minority_group") or "").strip()
    gender = str(profile.get("gender") or "All").strip()
    study_scope = str(profile.get("study_scope") or "both").strip().lower()
    income_inr = _income_in_inr(profile)
    pct_10 = _to_float(profile.get("pct_10"))
    pct_12 = _to_float(profile.get("pct_12"))
    percentage = _to_float(profile.get("percentage"))
    # Use the best relevant academic percentage when checking cutoffs
    effective_pct = percentage
    pct_label = "Latest exam"
    if effective_pct is None and pct_12 is not None:
        effective_pct = pct_12
        pct_label = "Class 12"
    elif effective_pct is None and pct_10 is not None:
        effective_pct = pct_10
        pct_label = "Class 10"

    user_tags = set(profile.get("special_tags") or [])
    if str(profile.get("residence_area") or "").lower() == "rural":
        user_tags.add("rural")
    inst_type = str(profile.get("institution_type") or "").lower()
    if inst_type == "govt":
        user_tags.add("govt_school")
    elif inst_type == "premier":
        user_tags.add("premier_institute")
    if str(profile.get("guardian_education") or "").lower() == "non_graduate":
        user_tags.add("first_gen")
    mode_of_study = str(profile.get("mode_of_study") or "regular").lower()
    hosteler_status = str(profile.get("hosteler_status") or "day_scholar").lower()
    has_other_sch = str(profile.get("has_active_scholarship") or "no").lower() == "yes"

    keyword = str(profile.get("keyword") or "").strip().lower()

    s_country = scholarship["country"]
    s_states = scholarship["states"]
    s_levels = scholarship["levels"]
    s_streams = scholarship["streams"]
    s_categories = scholarship["categories"]
    s_minorities = scholarship.get("minority_groups") or []
    s_genders = scholarship["genders"]
    s_scope = scholarship.get("study_scope", "domestic")
    s_tags = set(scholarship.get("special_tags") or [])
    s_type = scholarship["type"]

    checks: list[dict[str, str]] = []
    score = 0
    max_score = 0
    hard_fail = False
    soft_miss = 0

    # 1. Country / Study Scope check
    is_global = s_country == "International"
    if s_type == "state":
        if country != s_country:
            return None
        if state and state != "All" and "All" not in s_states and state not in s_states:
            return None
        checks.append({
            "criterion": "State Domicile",
            "status": "pass",
            "detail": f"Open to students of {', '.join(s_states[:3])}"
            + (f" (+{len(s_states)-3} more)" if len(s_states) > 3 else ""),
        })
        score += 20
        max_score += 20
    elif is_global:
        if study_scope == "domestic":
            # Keep international options mildly penalized unless user prefers abroad/both
            checks.append({
                "criterion": "Study Destination",
                "status": "warn",
                "detail": "International / study-abroad programme (you selected home country only)",
            })
            soft_miss += 1
            max_score += 15
        else:
            checks.append({
                "criterion": "Country / Scope",
                "status": "pass",
                "detail": "Open to international applicants including your country",
            })
            score += 18
            max_score += 18
    else:
        if country != s_country and s_scope == "domestic":
            return None
        if country == s_country:
            # Handle regional central schemes like Ishan Uday / NEC / PMSSS
            if "All" not in s_states:
                if state and state != "All" and state not in s_states:
                    return None
                if state and state != "All" and state in s_states:
                    checks.append({
                        "criterion": "Regional Eligibility",
                        "status": "pass",
                        "detail": f"Special scheme covering {state}",
                    })
                    score += 20
                    max_score += 20
                else:
                    checks.append({
                        "criterion": "Regional Eligibility",
                        "status": "info",
                        "detail": f"Covers {', '.join(s_states[:4])}"
                        + (f" (+{len(s_states)-4} more)" if len(s_states) > 4 else ""),
                    })
                    score += 8
                    max_score += 18
            else:
                checks.append({
                    "criterion": "Country / Domicile",
                    "status": "pass",
                    "detail": f"Open nationwide across {s_country}",
                })
                score += 15
                max_score += 15
        elif s_scope in {"abroad", "both"} and study_scope in {"abroad", "both"}:
            checks.append({
                "criterion": "Study Destination",
                "status": "pass",
                "detail": f"Available for students planning to study in {s_country}",
            })
            score += 12
            max_score += 15
        else:
            return None

    # 2. Education Level / Standard
    if level:
        max_score += 24
        if "All" in s_levels or level in s_levels:
            score += 24
            checks.append({
                "criterion": "Class / Education Level",
                "status": "pass",
                "detail": f"Covers {LEVEL_LABELS.get(level, level)}",
            })
        else:
            # Check adjacent levels as "Almost"
            ordered = list(LEVEL_LABELS.keys())
            adjacent = False
            if level in ordered:
                idx = ordered.index(level)
                adjacent = any(
                    lv in ordered and abs(ordered.index(lv) - idx) == 1 for lv in s_levels
                )
            if adjacent:
                soft_miss += 1
                score += 6
                readable = ", ".join(LEVEL_LABELS.get(x, x).split(" (")[0] for x in s_levels[:3])
                checks.append({
                    "criterion": "Class / Education Level",
                    "status": "warn",
                    "detail": f"For next/previous stage: {readable}",
                })
            else:
                hard_fail = True
                readable = ", ".join(LEVEL_LABELS.get(x, x).split(" (")[0] for x in s_levels[:3])
                checks.append({
                    "criterion": "Class / Education Level",
                    "status": "fail",
                    "detail": f"Requires {readable}",
                })

    # 3. Category / Caste
    if category:
        max_score += 20
        if "All" in s_categories or category in s_categories:
            score += 20
            if "All" in s_categories:
                checks.append({
                    "criterion": "Category / Caste",
                    "status": "pass",
                    "detail": "Open to all categories (General, OBC, SC, ST, EWS, Minority)",
                })
            else:
                checks.append({
                    "criterion": "Category / Caste",
                    "status": "pass",
                    "detail": f"Eligible for {CATEGORY_LABELS.get(category, category)}",
                })
        else:
            # EWS sometimes overlaps with General merit-cum-means schemes
            if category == "EWS" and "General" in s_categories:
                score += 18
                checks.append({
                    "criterion": "Category / Caste",
                    "status": "pass",
                    "detail": "Open under General / EWS merit-cum-means track",
                })
            else:
                hard_fail = True
                checks.append({
                    "criterion": "Category / Caste",
                    "status": "fail",
                    "detail": f"Restricted to {', '.join(s_categories)}",
                })

    # 4. Minority community sub-check
    if s_minorities and category == "Minority":
        max_score += 8
        if not minority_group or minority_group == "Any" or minority_group in s_minorities:
            score += 8 if minority_group else 5
            checks.append({
                "criterion": "Minority Community",
                "status": "pass" if minority_group else "info",
                "detail": f"Notified communities: {', '.join(s_minorities)}",
            })
        else:
            hard_fail = True
            checks.append({
                "criterion": "Minority Community",
                "status": "fail",
                "detail": f"Specifically for {', '.join(s_minorities)}",
            })

    # 5. Gender
    if gender and gender != "All":
        max_score += 14
        if "All" in s_genders or gender in s_genders:
            score += 14
            detail = (
                "Open to all genders"
                if "All" in s_genders
                else f"Dedicated scheme for {', '.join(s_genders)} students"
            )
            checks.append({"criterion": "Gender", "status": "pass", "detail": detail})
        else:
            hard_fail = True
            checks.append({
                "criterion": "Gender",
                "status": "fail",
                "detail": f"Only for {', '.join(s_genders)} applicants",
            })

    # 6. Stream / Field of Study
    if stream and stream != "Any":
        max_score += 12
        if "Any" in s_streams or "General" in s_streams or stream in s_streams:
            score += 12
            detail = (
                "Accepts all streams / courses"
                if "Any" in s_streams
                else f"Covers {STREAM_LABELS.get(stream, stream)}"
            )
            checks.append({"criterion": "Stream / Field", "status": "pass", "detail": detail})
        else:
            soft_miss += 1
            checks.append({
                "criterion": "Stream / Field",
                "status": "warn",
                "detail": f"Focused on {', '.join(s_streams[:3])}",
            })

    # 7. Annual Family Income
    cap_inr = scholarship.get("income_max_inr")
    cap_usd = scholarship.get("income_max_usd")
    if cap_inr is not None or cap_usd is not None:
        max_score += 18
        if income_inr is not None:
            effective_cap_inr = cap_inr if cap_inr is not None else (cap_usd * INR_PER_CURRENCY["USD"])
            if income_inr <= effective_cap_inr:
                score += 18
                cap_label = (
                    _format_inr(cap_inr)
                    if cap_inr is not None
                    else f"${int(cap_usd):,}"
                )
                checks.append({
                    "criterion": "Family Income",
                    "status": "pass",
                    "detail": f"Your income fits within the {cap_label}/year ceiling",
                })
            elif income_inr <= effective_cap_inr * 1.25:
                soft_miss += 1
                score += 7
                cap_label = (
                    _format_inr(cap_inr)
                    if cap_inr is not None
                    else f"${int(cap_usd):,}"
                )
                checks.append({
                    "criterion": "Family Income",
                    "status": "warn",
                    "detail": f"Slightly above typical {cap_label}/year ceiling — verify latest relaxation",
                })
            else:
                hard_fail = True
                cap_label = (
                    _format_inr(cap_inr)
                    if cap_inr is not None
                    else f"${int(cap_usd):,}"
                )
                checks.append({
                    "criterion": "Family Income",
                    "status": "fail",
                    "detail": f"Requires annual family income ≤ {cap_label}",
                })
        else:
            cap_label = _format_inr(cap_inr) if cap_inr is not None else f"${int(cap_usd):,}"
            score += 9
            checks.append({
                "criterion": "Family Income",
                "status": "info",
                "detail": f"Income limit applies: ≤ {cap_label}/year (enter income to verify)",
            })
    else:
        checks.append({
            "criterion": "Family Income",
            "status": "pass",
            "detail": "No strict family income ceiling",
        })

    # 8. Academic Percentage (uses latest %, Class 12 %, or Class 10 %)
    min_pct = scholarship.get("min_percentage")
    if min_pct is not None:
        max_score += 14
        if effective_pct is not None:
            if effective_pct >= min_pct:
                score += 14
                checks.append({
                    "criterion": "Academic Score",
                    "status": "pass",
                    "detail": f"{pct_label} {effective_pct:g}% meets the {min_pct:g}% minimum requirement",
                })
            elif effective_pct >= min_pct - 7:
                soft_miss += 1
                score += 6
                checks.append({
                    "criterion": "Academic Score",
                    "status": "warn",
                    "detail": f"Close to cutoff ({min_pct:g}% required, {pct_label}: {effective_pct:g}%)",
                })
            else:
                hard_fail = True
                checks.append({
                    "criterion": "Academic Score",
                    "status": "fail",
                    "detail": f"Requires at least {min_pct:g}% ({pct_label}: {effective_pct:g}%)",
                })
        else:
            score += 7
            checks.append({
                "criterion": "Academic Score",
                "status": "info",
                "detail": f"Minimum {min_pct:g}% usually required (add your 10th/12th/latest % to verify)",
            })

    # 9. Special Tags (PwD, orphan/single parent, govt school, rural, sports, premier institute)
    if s_tags:
        strict_tags = s_tags & {"pwd", "orphan", "single_parent", "govt_school", "sports", "premier_institute"}
        bonus_tags = s_tags - strict_tags
        if strict_tags:
            max_score += 12
            if user_tags & strict_tags:
                score += 12
                checks.append({
                    "criterion": "Special Condition",
                    "status": "pass",
                    "detail": f"Matches your profile ({', '.join(sorted(user_tags & strict_tags)).replace('_', ' ')})",
                })
            elif user_tags:
                # User specified tags but none match strict requirement
                soft_miss += 1
                checks.append({
                    "criterion": "Special Condition",
                    "status": "warn",
                    "detail": f"Specifically targets: {', '.join(sorted(strict_tags)).replace('_', ' ')}",
                })
            else:
                score += 4
                checks.append({
                    "criterion": "Special Condition",
                    "status": "info",
                    "detail": f"Check if applicable: {', '.join(sorted(strict_tags)).replace('_', ' ')}",
                })
        if bonus_tags and (user_tags & bonus_tags):
            score += 4
            checks.append({
                "criterion": "Priority Preference",
                "status": "pass",
                "detail": f"Priority given to {', '.join(sorted(user_tags & bonus_tags)).replace('_', ' ')} students",
            })

    # 9b. NSP Compliance checks (Mode of Study, Hosteler allowance note, Single-scholarship rule)
    if s_type in {"central", "state"}:
        if mode_of_study == "distance":
            soft_miss += 1
            checks.append({
                "criterion": "Mode of Study",
                "status": "warn",
                "detail": "Most Central & State schemes require Regular / Full-Time enrollment (not distance/correspondence)",
            })
        elif hosteler_status == "hosteler":
            checks.append({
                "criterion": "Hostel Allowance",
                "status": "info",
                "detail": "Hostelers often qualify for higher maintenance stipends on NSP / State portals",
            })
        if has_other_sch:
            checks.append({
                "criterion": "One-Scholarship Rule",
                "status": "warn",
                "detail": "NSP/Govt portals typically forbid holding two government scholarships simultaneously",
            })

    # Keyword boost / soft filter
    if keyword:
        haystack = " ".join([
            scholarship["title"],
            scholarship["provider"],
            scholarship["description"],
            " ".join(scholarship["eligibility_summary"]),
            scholarship["portal_name"],
            " ".join(s_streams),
            " ".join(s_categories),
        ]).lower()
        if keyword in haystack:
            score += 10
            max_score += 10
        else:
            max_score += 10

    pct_score = round((score / max_score) * 100) if max_score > 0 else 80
    pct_score = max(0, min(100, pct_score))

    if hard_fail:
        status = "not_eligible"
    elif soft_miss == 0 and pct_score >= 70:
        status = "eligible"
    else:
        status = "almost_eligible"

    return {
        **scholarship,
        "match_score": pct_score,
        "eligibility_status": status,
        "checks": checks,
    }


def match_scholarships(
    scholarships: list[dict[str, Any]],
    profile: dict[str, Any],
    include_not_eligible: bool = False,
) -> dict[str, Any]:
    """Run eligibility matching across all scholarships and compute summary stats."""
    matched: list[dict[str, Any]] = []
    keyword = str(profile.get("keyword") or "").strip().lower()

    for sch in scholarships:
        result = evaluate_scholarship(sch, profile)
        if result is None:
            continue
        if result["eligibility_status"] == "not_eligible" and not include_not_eligible:
            continue
        if keyword:
            haystack = " ".join([
                sch["title"],
                sch["provider"],
                sch["description"],
                " ".join(sch["eligibility_summary"]),
                sch["portal_name"],
            ]).lower()
            if keyword not in haystack and result["eligibility_status"] == "not_eligible":
                continue
        matched.append(result)

    status_rank = {"eligible": 0, "almost_eligible": 1, "not_eligible": 2}
    type_rank = {"state": 0, "central": 1, "private": 2, "international": 3}

    matched.sort(
        key=lambda x: (
            status_rank.get(x["eligibility_status"], 9),
            -x["match_score"],
            -int(x.get("is_featured", False)),
            type_rank.get(x["type"], 9),
            x["title"].lower(),
        )
    )

    counts = {
        "total": len(matched),
        "eligible": sum(1 for m in matched if m["eligibility_status"] == "eligible"),
        "almost_eligible": sum(1 for m in matched if m["eligibility_status"] == "almost_eligible"),
        "central": sum(1 for m in matched if m["type"] == "central"),
        "state": sum(1 for m in matched if m["type"] == "state"),
        "private": sum(1 for m in matched if m["type"] == "private"),
        "international": sum(1 for m in matched if m["type"] == "international"),
    }

    return {"results": matched, "counts": counts}
