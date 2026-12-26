/* Main SPA controller for Scholarship Finder */
(function () {
  const { esc, safeUrl, typeLabel, statusLabel, statusIcon, scholarshipCard, scholarshipTable, portalCard, googlePackCard, webResultCard, showToast, openModal, closeModal } = window.SFComponents;
  const S = window.SFState;
  const Api = window.SFApi;

  const INCOME_PRESETS_INR = [
    { label: "≤ ₹1L", val: "100000" },
    { label: "≤ ₹2.5L", val: "250000" },
    { label: "≤ ₹4.5L", val: "450000" },
    { label: "≤ ₹6L", val: "600000" },
    { label: "≤ ₹8L", val: "800000" },
    { label: "No Limit", val: "" },
  ];

  // ---------- Theme & Navigation ----------
  function initTheme() {
    const saved = localStorage.getItem("sf_theme");
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.setAttribute("data-theme", saved || (prefersDark ? "dark" : "light"));
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("sf_theme", next);
  }

  function updateNav() {
    document.querySelectorAll(".nav-link").forEach((a) => {
      const target = a.getAttribute("data-nav");
      a.classList.toggle("active", target === S.route || (S.route === "results" && target === "home"));
      a.classList.toggle("locked", !S.profileCompleted && !["home", "dashboard"].includes(target));
    });
    const badge = document.getElementById("saved-count");
    if (badge) {
      badge.textContent = String(S.bookmarks.length);
      badge.hidden = S.bookmarks.length === 0;
    }
    const authBtn = document.getElementById("btn-auth-open");
    if (authBtn) {
      authBtn.textContent = S.user ? S.user.name.split(" ")[0] : "Sign in";
    }
    const navLinks = document.getElementById("nav-links");
    if (navLinks) navLinks.classList.remove("open");
  }

  function navigate(route) {
    const valid = ["home", "results", "browse", "deadlines", "portals", "discover", "history", "saved", "dashboard"];
    let next = valid.includes(route) ? route : "home";
    if (!S.profileCompleted && !["home", "dashboard"].includes(next)) {
      showToast("Please complete your student profile first to check all scholarship eligibilities.");
      next = "home";
      S.editingProfile = true;
    }
    S.route = next;
    if (window.location.hash !== "#" + S.route) {
      window.location.hash = S.route;
    }
    Api.heartbeat(S.route, S.profile.country, S.profile.state).catch(() => {});
    updateNav();
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------- Render Router ----------
  function render() {
    const main = document.getElementById("app-main");
    if (!main || !S.options) return;

    if (S.route === "home") main.innerHTML = renderHome();
    else if (S.route === "results") main.innerHTML = renderResults();
    else if (S.route === "browse") main.innerHTML = renderBrowse();
    else if (S.route === "deadlines") main.innerHTML = renderDeadlines();
    else if (S.route === "portals") main.innerHTML = renderPortals();
    else if (S.route === "discover") main.innerHTML = renderDiscover();
    else if (S.route === "history") main.innerHTML = renderHistory();
    else if (S.route === "saved") main.innerHTML = renderSaved();
    else if (S.route === "dashboard") main.innerHTML = renderDashboard();

    bindViewEvents();
    if (window.SFFx) window.SFFx.refresh();
  }

  // ---------- View 1: Home / Official NSP-Style 5-Step Eligibility Wizard ----------
  const WIZARD_STEPS = [
    { n: 1, short: "Domicile", sub: "OTR & Region" },
    { n: 2, short: "Course", sub: "Present Study" },
    { n: 3, short: "Marks", sub: "10th / 12th / % " },
    { n: 4, short: "Income & DBT", sub: "Category & Bank" },
    { n: 5, short: "Declaration", sub: "Review & Match" },
  ];

  function calcAge(dobStr) {
    if (!dobStr) return null;
    const dob = new Date(dobStr);
    if (Number.isNaN(dob.getTime())) return null;
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const m = today.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age -= 1;
    return age >= 3 && age <= 90 ? age : null;
  }

  function renderWizardStepContent(step) {
    const p = S.profile;
    const states = S.options.countries[p.country] || ["All"];
    const showClass12 = !["class_1_8", "class_9_10"].includes(p.level);
    const age = calcAge(p.dob);
    const years = Array.from({ length: 18 }, (_, i) => String(new Date().getFullYear() - i));

    if (step === 1) {
      return `
        <div class="wizard-head">
          <div class="wizard-kicker">Section 1 of 5 · One-Time Registration (OTR) &amp; Domicile Details</div>
          <h2>Applicant identity &amp; domicile location</h2>
          <p>Just like the National Scholarship Portal (NSP), scholarship eligibility starts with your domicile state, age, and area category.</p>
        </div>
        <div class="form-stack">
          <div class="form-grid">
            <div class="field">
              <label for="f-name">Full Name (as per Aadhaar / Marksheet) <span class="field-hint">Optional</span></label>
              <input id="f-name" class="input" type="text" placeholder="e.g. Aarav Sharma" value="${esc(p.full_name || "")}" />
            </div>
            <div class="field">
              <label>
                Date of Birth (DD / MM / YYYY)
                <span id="dob-age-chip" class="${age ? "age-chip" : "field-hint"}">${age ? `Age: ${age} yrs` : "Checks age limits"}</span>
              </label>
              ${(() => {
                const parts = String(p.dob || "").split("-");
                const yVal = parts[0] || "";
                const mVal = parts[1] || "";
                const dVal = parts[2] || "";
                const days = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0"));
                const months = [
                  ["01", "Jan"], ["02", "Feb"], ["03", "Mar"], ["04", "Apr"],
                  ["05", "May"], ["06", "Jun"], ["07", "Jul"], ["08", "Aug"],
                  ["09", "Sep"], ["10", "Oct"], ["11", "Nov"], ["12", "Dec"],
                ];
                const curY = new Date().getFullYear();
                const birthYears = Array.from({ length: 48 }, (_, i) => String(curY - 5 - i));
                return `
                  <div class="dob-group">
                    <select id="f-dob-day" class="select" aria-label="Birth day">
                      <option value="">Day</option>
                      ${days.map((d) => `<option value="${d}" ${dVal === d ? "selected" : ""}>${d}</option>`).join("")}
                    </select>
                    <select id="f-dob-month" class="select" aria-label="Birth month">
                      <option value="">Month</option>
                      ${months.map(([mv, ml]) => `<option value="${mv}" ${mVal === mv ? "selected" : ""}>${ml}</option>`).join("")}
                    </select>
                    <select id="f-dob-year" class="select" aria-label="Birth year">
                      <option value="">Year</option>
                      ${birthYears.map((y) => `<option value="${y}" ${yVal === y ? "selected" : ""}>${y}</option>`).join("")}
                    </select>
                  </div>
                  <span id="dob-error" class="field-error" hidden></span>
                `;
              })()}
            </div>
          </div>
          <div class="form-grid-3">
            <div class="field">
              <label for="f-country">Domicile Country</label>
              <select id="f-country" class="select">
                ${Object.keys(S.options.countries).map((c) => `<option value="${esc(c)}" ${p.country === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="f-state">${p.country === "India" ? "Domicile State / UT" : "State / Region"}</label>
              <select id="f-state" class="select">
                <option value="All" ${p.state === "All" ? "selected" : ""}>All States / Any</option>
                ${states.filter((st) => st !== "All").map((st) => `<option value="${esc(st)}" ${p.state === st ? "selected" : ""}>${esc(st)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="f-district">Home District <span class="field-hint">Optional</span></label>
              <input id="f-district" class="input" type="text" placeholder="e.g. Pune / Lucknow" value="${esc(p.district || "")}" />
            </div>
          </div>
          <div class="field">
            <label>Residence Area Type</label>
            <div class="segment">
              ${(S.options.residence_areas || []).map((ra) => `
                <button type="button" class="segment-btn ${p.residence_area === ra.value ? "active" : ""}" data-residence="${esc(ra.value)}">${esc(ra.label)}</button>
              `).join("")}
            </div>
          </div>
        </div>
      `;
    }

    if (step === 2) {
      return `
        <div class="wizard-head">
          <div class="wizard-kicker">Section 2 of 5 · Present Academic &amp; Institution Details</div>
          <h2>Current course, mode of study &amp; institution</h2>
          <p>Central and State portals verify course level, regular enrollment, hosteler status, and institution state before unlocking schemes.</p>
        </div>
        <div class="form-stack">
          <div class="form-grid">
            <div class="field">
              <label for="f-level">Scholarship Scheme Level / Present Class</label>
              <select id="f-level" class="select">
                ${S.options.levels.map((lv) => `<option value="${esc(lv.value)}" ${p.level === lv.value ? "selected" : ""}>${esc(lv.label)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="f-stream">Discipline / Stream / Subject Group</label>
              <select id="f-stream" class="select">
                ${S.options.streams.map((st) => `<option value="${esc(st.value)}" ${p.stream === st.value ? "selected" : ""}>${esc(st.label)}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="form-grid-3">
            <div class="field">
              <label for="f-inst">Institution Type</label>
              <select id="f-inst" class="select">
                ${(S.options.institution_types || []).map((it) => `<option value="${esc(it.value)}" ${p.institution_type === it.value ? "selected" : ""}>${esc(it.label)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="f-inst-state">Present Institution State</label>
              <select id="f-inst-state" class="select">
                <option value="Same as Domicile" ${p.institution_state === "Same as Domicile" ? "selected" : ""}>Same as Domicile</option>
                ${states.filter((st) => st !== "All").map((st) => `<option value="${esc(st)}" ${p.institution_state === st ? "selected" : ""}>${esc(st)}</option>`).join("")}
                <option value="Abroad / Outside Country" ${p.institution_state === "Abroad / Outside Country" ? "selected" : ""}>Abroad / Outside Country</option>
              </select>
            </div>
            <div class="field">
              <label for="f-year">Present Year of Study</label>
              <select id="f-year" class="select">
                ${(S.options.study_years || []).map((yr) => `<option value="${esc(yr)}" ${p.study_year === yr ? "selected" : ""}>${esc(yr)}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="form-grid">
            <div class="field">
              <label>Mode of Study (NSP Required)</label>
              <div class="segment">
                <button type="button" class="segment-btn ${p.mode_of_study === "regular" ? "active" : ""}" data-mode="regular">Regular / Full-Time</button>
                <button type="button" class="segment-btn ${p.mode_of_study === "distance" ? "active" : ""}" data-mode="distance">Distance / Part-Time</button>
              </div>
            </div>
            <div class="field">
              <label>Accommodation Type</label>
              <div class="segment">
                <button type="button" class="segment-btn ${p.hosteler_status === "day_scholar" ? "active" : ""}" data-hostel="day_scholar">Day Scholar</button>
                <button type="button" class="segment-btn ${p.hosteler_status === "hosteler" ? "active" : ""}" data-hostel="hosteler">Hosteler</button>
              </div>
            </div>
          </div>
          <div class="field">
            <label>Target Study Destination</label>
            <div class="segment" id="scope-segment">
              ${[
                { v: "domestic", l: "Home Country Only" },
                { v: "both", l: "Home Country & Abroad" },
                { v: "abroad", l: "Study Abroad Focus" },
              ].map((o) => `<button type="button" class="segment-btn ${p.study_scope === o.v ? "active" : ""}" data-scope="${o.v}">${esc(o.l)}</button>`).join("")}
            </div>
          </div>
        </div>
      `;
    }

    if (step === 3) {
      return `
        <div class="wizard-head">
          <div class="wizard-kicker">Section 3 of 5 · Previous Qualifying Examination &amp; Marks</div>
          <h2>Class 10, Class 12 &amp; latest academic scores</h2>
          <p>Merit-cum-means and board topper schemes verify your exact board percentage, passing year, and entrance exam qualification.</p>
        </div>
        <div class="form-stack">
          <div class="form-grid-3">
            <div class="field">
              <label for="f-board10">Class 10 Board</label>
              <select id="f-board10" class="select">
                ${(S.options.boards || []).map((b) => `<option value="${esc(b)}" ${p.board_10 === b ? "selected" : ""}>${esc(b)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="f-year10">Class 10 Passing Year</label>
              <select id="f-year10" class="select">
                <option value="">Select Year</option>
                ${years.map((y) => `<option value="${y}" ${p.pass_year_10 === y ? "selected" : ""}>${y}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="f-pct10">Class 10 Percentage (%)</label>
              <input id="f-pct10" class="input" type="number" min="0" max="100" step="0.1" placeholder="e.g. 86.5" value="${esc(p.pct_10 || "")}" />
            </div>
          </div>
          ${showClass12 ? `
            <div class="form-grid-3">
              <div class="field">
                <label for="f-board12">Class 12 / Diploma Board</label>
                <select id="f-board12" class="select">
                  ${(S.options.boards || []).map((b) => `<option value="${esc(b)}" ${p.board_12 === b ? "selected" : ""}>${esc(b)}</option>`).join("")}
                </select>
              </div>
              <div class="field">
                <label for="f-year12">Class 12 Passing Year</label>
                <select id="f-year12" class="select">
                  <option value="">Select Year</option>
                  ${years.map((y) => `<option value="${y}" ${p.pass_year_12 === y ? "selected" : ""}>${y}</option>`).join("")}
                </select>
              </div>
              <div class="field">
                <label for="f-pct12">Class 12 / Diploma (%)</label>
                <input id="f-pct12" class="input" type="number" min="0" max="100" step="0.1" placeholder="e.g. 84.0" value="${esc(p.pct_12 || "")}" />
              </div>
            </div>
          ` : ""}
          <div class="form-grid-3">
            <div class="field">
              <label for="f-pct">Latest Exam / CGPA (%)</label>
              <input id="f-pct" class="input" type="number" min="0" max="100" step="0.1" placeholder="e.g. 79.5" value="${esc(p.percentage || "")}" />
            </div>
            <div class="field">
              <label for="f-exam">Competitive Exam Qualified</label>
              <select id="f-exam" class="select">
                ${(S.options.exams || []).map((ex) => `<option value="${esc(ex)}" ${p.exam_qualified === ex ? "selected" : ""}>${esc(ex)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label>Receiving any Govt scholarship now?</label>
              <div class="segment">
                <button type="button" class="segment-btn ${p.has_active_scholarship === "no" ? "active" : ""}" data-active-sch="no">No</button>
                <button type="button" class="segment-btn ${p.has_active_scholarship === "yes" ? "active" : ""}" data-active-sch="yes">Yes</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    if (step === 4) {
      return `
        <div class="wizard-head">
          <div class="wizard-kicker">Section 4 of 5 · Community, Family Income &amp; DBT Readiness</div>
          <h2>Category, socio-economic profile &amp; NSP readiness</h2>
          <p>Income ceilings, caste certificates, and NPCI Aadhaar-seeded bank accounts determine final DBT eligibility.</p>
        </div>
        <div class="form-stack">
          <div class="form-grid-3">
            <div class="field">
              <label for="f-category">Community / Caste Category</label>
              <select id="f-category" class="select">
                ${S.options.categories.map((cat) => `<option value="${esc(cat.value)}" ${p.category === cat.value ? "selected" : ""}>${esc(cat.label)}</option>`).join("")}
              </select>
            </div>
            <div class="field" id="minority-wrap" ${p.category === "Minority" ? "" : "hidden"}>
              <label for="f-minority">Notified Minority Religion</label>
              <select id="f-minority" class="select">
                <option value="">Any Minority Community</option>
                ${S.options.minority_groups.map((m) => `<option value="${esc(m)}" ${p.minority_group === m ? "selected" : ""}>${esc(m)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="f-gender">Gender</label>
              <select id="f-gender" class="select">
                ${S.options.genders.map((g) => `<option value="${esc(g)}" ${p.gender === g ? "selected" : ""}>${esc(g === "All" ? "Prefer not to say / Show all" : g)}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="field">
            <label for="f-income">Annual Family Income (all sources) <span class="field-hint">As per Income Certificate</span></label>
            <div class="income-group">
              <select id="f-currency" class="select" aria-label="Currency">
                ${S.options.currencies.map((cur) => `<option value="${esc(cur)}" ${p.currency === cur ? "selected" : ""}>${esc(cur)}</option>`).join("")}
              </select>
              <input id="f-income" class="input" type="number" min="0" step="1000" placeholder="e.g. 250000" value="${esc(p.annual_income)}" />
            </div>
            ${p.currency === "INR" ? `
              <div class="chip-row">
                ${INCOME_PRESETS_INR.map((pr) => `<button type="button" class="chip ${String(p.annual_income) === pr.val ? "active" : ""}" data-income-preset="${pr.val}">${esc(pr.label)}</button>`).join("")}
              </div>
            ` : ""}
          </div>
          <div class="form-grid">
            <div class="field">
              <label for="f-occupation">Parent / Guardian Occupation</label>
              <select id="f-occupation" class="select">
                ${(S.options.parent_occupations || []).map((oc) => `<option value="${esc(oc)}" ${p.parent_occupation === oc ? "selected" : ""}>${esc(oc)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="f-gedu">Parent Highest Education <span class="field-hint">Detects First-Gen</span></label>
              <select id="f-gedu" class="select">
                <option value="non_graduate" ${p.guardian_education === "non_graduate" ? "selected" : ""}>Non-Graduate (First-Gen Learner)</option>
                <option value="graduate" ${p.guardian_education === "graduate" ? "selected" : ""}>Graduate / Degree Holder</option>
                <option value="postgraduate" ${p.guardian_education === "postgraduate" ? "selected" : ""}>Postgraduate / Professional</option>
              </select>
            </div>
          </div>
          <div class="readiness-box">
            <h4>
              <span>Official Portal &amp; DBT Application Readiness</span>
              <span class="field-hint">${[p.has_aadhaar_otr, p.has_dbt_bank, p.has_income_caste_cert].filter(Boolean).length}/3 Ready</span>
            </h4>
            <div class="readiness-grid">
              <label class="check-pill ${p.has_aadhaar_otr ? "checked" : ""}">
                <input type="checkbox" id="f-otr" ${p.has_aadhaar_otr ? "checked" : ""} />
                <span>Aadhaar / NSP OTR ID</span>
              </label>
              <label class="check-pill ${p.has_dbt_bank ? "checked" : ""}">
                <input type="checkbox" id="f-dbt" ${p.has_dbt_bank ? "checked" : ""} />
                <span>NPCI / Aadhaar-seeded Bank</span>
              </label>
              <label class="check-pill ${p.has_income_caste_cert ? "checked" : ""}">
                <input type="checkbox" id="f-cert" ${p.has_income_caste_cert ? "checked" : ""} />
                <span>Income &amp; Caste Certificate</span>
              </label>
            </div>
          </div>
        </div>
      `;
    }

    // Step 5: Special Conditions & Full Official Review Table
    const levelLabel = (S.options.levels.find((l) => l.value === p.level)?.label || p.level).split(" (")[0];
    const readyCount = [p.has_aadhaar_otr, p.has_dbt_bank, p.has_income_caste_cert].filter(Boolean).length;
    return `
      <div class="wizard-head">
        <div class="wizard-kicker">Section 5 of 5 · Special Categories &amp; Final Eligibility Review</div>
        <h2>Confirm details &amp; unlock matching schemes</h2>
        <p>Check any applicable special category below, verify your NSP-style summary table, and view verified official deadlines.</p>
      </div>
      <div class="form-stack">
        <div class="tag-grid">
          ${S.options.special_tags.map((t) => {
            const checked = p.special_tags.includes(t.value);
            return `
              <label class="check-pill ${checked ? "checked" : ""}">
                <input type="checkbox" value="${esc(t.value)}" class="tag-checkbox" ${checked ? "checked" : ""} />
                <span>${esc(t.label)}</span>
              </label>
            `;
          }).join("")}
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="f-keyword">Keyword / Interest <span class="field-hint">Optional</span></label>
            <input id="f-keyword" class="input" type="text" placeholder="e.g. MBBS, Laptop, BTech, Girl Child, Research" value="${esc(p.keyword || "")}" />
          </div>
          <div class="field" style="justify-content:flex-end;">
            <label class="check-pill ${p.include_not_eligible ? "checked" : ""}">
              <input type="checkbox" id="f-include-not" ${p.include_not_eligible ? "checked" : ""} />
              <span>Also show schemes I don't currently qualify for</span>
            </label>
          </div>
        </div>

        <table class="review-table" aria-label="Eligibility profile summary">
          <tbody>
            <tr><th>Applicant &amp; Domicile</th><td>${esc(p.full_name ? `${p.full_name} · ` : "")}${esc(p.district ? `${p.district}, ` : "")}${esc(p.state !== "All" ? `${p.state}, ${p.country}` : p.country)} (${esc(p.residence_area.replace("_", " "))})${age ? ` · Age ${age}` : ""}</td></tr>
            <tr><th>Course &amp; Institution</th><td>${esc(levelLabel)} · ${esc(p.stream)} · ${esc(p.mode_of_study === "distance" ? "Distance" : "Regular")} · ${esc(p.hosteler_status === "hosteler" ? "Hosteler" : "Day Scholar")} (${esc(p.institution_type)})</td></tr>
            <tr><th>Academic Scores</th><td>${esc([p.pct_10 ? `10th: ${p.pct_10}% (${p.board_10})` : "", p.pct_12 ? `12th: ${p.pct_12}%` : "", p.percentage ? `Latest: ${p.percentage}%` : "", p.exam_qualified && p.exam_qualified !== "None" ? `Exam: ${p.exam_qualified}` : ""].filter(Boolean).join(" · ") || "Not specified")}</td></tr>
            <tr><th>Category &amp; Income</th><td>${esc(p.category)}${p.minority_group ? ` (${esc(p.minority_group)})` : ""} · ${esc(p.gender)} · ${esc(p.annual_income ? `≤ ${p.currency} ${Number(p.annual_income).toLocaleString()}/yr` : "No ceiling")} · ${readyCount}/3 DBT Docs Ready</td></tr>
          </tbody>
        </table>
      </div>
    `;
  }

  function renderHome() {
    const step = Math.max(1, Math.min(5, S.wizardStep || 1));
    const totalSch = S.stats?.total_scholarships ?? 105;
    const totalPortals = S.stats?.total_portals ?? 58;
    const activeNow = S.stats?.active_now ?? 1;
    const totalProfiles = S.stats?.total_profiles ?? 0;
    const showOnboarding = !S.profileCompleted || S.editingProfile;

    // 1. Buddy4Study-style Home Portal (after profile is complete)
    if (!showOnboarding) {
      const topMatches = (S.matchData?.results || []).slice(0, 6);
      const eligCount = S.matchData?.counts?.eligible ?? topMatches.length;
      const allSch = S.allQuickScholarships || [];
      const displayCards = topMatches.length ? topMatches : allSch.slice(0, 6);
      const quickStates = ["Uttar Pradesh", "Maharashtra", "Karnataka", "Gujarat", "West Bengal", "Bihar", "Jharkhand", "Madhya Pradesh", "Rajasthan", "Telangana", "Andhra Pradesh", "Tamil Nadu", "Kerala", "Odisha", "Delhi"];

      return `
        <div class="container fade-in">
          <section class="b4s-banner">
            <div class="b4s-banner-top">
              <div>
                <div style="font-size:0.78rem;color:#bfdbfe;font-weight:600;margin-bottom:6px;">
                  <span class="live-dot" style="margin-right:6px;"></span>${activeNow} active now · ${totalSch} verified schemes · ${totalPortals} official portals
                </div>
                <h1>${esc(S.profile.full_name ? `Welcome, ${S.profile.full_name}` : "Your Personalized Scholarship Portal")}</h1>
                <p>Based on your saved profile (${esc(S.profile.state)}, ${esc(S.profile.category)}, ${esc((S.options.levels.find((l) => l.value === S.profile.level)?.label || S.profile.level).split(" (")[0])}), you currently match <strong>${eligCount} eligible scholarships</strong>.</p>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-outline btn-sm" id="btn-edit-profile" style="background:rgba(255,255,255,0.14);color:#fff;border-color:rgba(255,255,255,0.35);">Edit My Profile</button>
                <button type="button" class="btn btn-orange btn-sm" id="btn-open-results">View All Matches (${S.matchData?.counts?.total ?? 0}) →</button>
              </div>
            </div>

            <form class="b4s-search-bar" id="b4s-home-search">
              <input id="b4s-search-input" type="search" placeholder="Search scholarships by name, class, state, caste, Buddy4Study or private CSR…" />
              <button type="submit" class="btn btn-orange">Search Scholarships</button>
            </form>

            <div class="b4s-quick-chips">
              ${[
                ["Class 10", "class_9_10"], ["Class 12", "class_11_12"], ["College / UG", "ug"],
                ["Postgraduate", "pg"], ["Girls", "girl"], ["SC / ST / OBC", "sc"],
                ["Engineering", "engineering"], ["Private CSR", "private"], ["Study Abroad", "international"],
              ].map(([lbl, kw]) => `<button type="button" class="b4s-chip" data-b4s-quick="${kw}">${lbl}</button>`).join("")}
            </div>
          </section>

          <div class="b4s-sec-head">
            <h2>Browse by Category</h2>
            <span>Click any category to filter instantly</span>
          </div>
          <div class="cat-tile-grid">
            ${[
              ["S1", "School (1–12)", "level:class_11_12", ""],
              ["UG", "Undergraduate", "level:ug", ""],
              ["PG", "Postgraduate", "level:pg", "purple"],
              ["PhD", "Research / PhD", "level:phd", "purple"],
              ["GW", "Girls & Women", "q:girl", "orange"],
              ["CS", "SC / ST / OBC", "q:post-matric", "green"],
              ["MN", "Minority", "q:minority", "green"],
              ["PR", "Private & CSR", "type:private", "orange"],
              ["GL", "Study Abroad", "type:international", "purple"],
            ].map(([ico, lbl, act, clr]) => `
              <button type="button" class="cat-tile" data-cat-jump="${act}">
                <span class="cat-tile-icon ${clr}">${ico}</span>
                <span>${lbl}</span>
              </button>
            `).join("")}
          </div>

          <section class="state-strip">
            <h3>State Government Scholarships (All 28 States &amp; 8 UTs)</h3>
            <div class="chip-row">
              ${quickStates.map((st) => `<button type="button" class="chip" data-state-jump="${esc(st)}">${esc(st)}</button>`).join("")}
              <button type="button" class="chip active" data-nav="portals">All 36 States &amp; UTs →</button>
            </div>
          </section>

          <div class="b4s-sec-head">
            <h2>${topMatches.length ? "Top Eligible Scholarships for You" : "Featured & Live Scholarships"}</h2>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-outline btn-sm" data-nav="deadlines">Deadline Timeline</button>
              <button type="button" class="btn btn-primary btn-sm" data-nav="discover">Search Buddy4Study &amp; Google</button>
            </div>
          </div>
          <div class="card-grid">
            ${displayCards.map((s) => scholarshipCard(s, Boolean(topMatches.length))).join("")}
          </div>
        </div>
      `;
    }

    // 2. First-Time Mandatory Profile Onboarding (or Edit Profile mode)
    return `
      <div class="container fade-in">
        <section class="onboard-hero">
          <div>
            <div style="font-size:0.76rem;font-weight:700;color:#fde68a;margin-bottom:5px;letter-spacing:0.04em;text-transform:uppercase;">
              ${S.profileCompleted ? "Update Student Profile" : "Step 1 Required · Create Your Student Profile"}
            </div>
            <h1>${S.profileCompleted ? "Edit Your Eligibility Profile" : "Build Your Profile to Unlock All Scholarships"}</h1>
            <p>
              Enter your complete details once — domicile, date of birth, standard, 10th &amp; 12th marks, category, and income.
              We immediately check your eligibility across all <strong>${totalSch} verified Central, State, Private/CSR &amp; Global schemes</strong>.
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${S.profileCompleted ? `<button type="button" class="btn btn-glass btn-sm" id="btn-cancel-edit">Cancel</button>` : ""}
            <span class="badge" style="background:rgba(255,255,255,0.16);color:#fff;padding:6px 10px;">${activeNow} Active · ${totalProfiles} Profiles</span>
          </div>
        </section>

        <form class="wizard-shell" id="match-form">
          <aside class="wizard-sidebar">
            <div class="wizard-side-title">Eligibility Form (NSP Style)</div>
            ${WIZARD_STEPS.map((ws) => `
              <button
                type="button"
                class="wizard-step-btn ${ws.n === step ? "active" : ws.n < step ? "done" : ""}"
                data-goto-step="${ws.n}"
              >
                <span class="step-num">${ws.n < step ? "✓" : ws.n}</span>
                <span class="step-text">
                  <strong>${esc(ws.short)}</strong>
                  <span>${esc(ws.sub)}</span>
                </span>
              </button>
            `).join("")}
            <div class="wizard-progress-meta">
              <div style="display:flex;justify-content:space-between;">
                <span>Completion</span>
                <strong>${step * 20}%</strong>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${step * 20}%"></div></div>
            </div>
          </aside>

          <div class="wizard-body">
            <div class="fade-in">${renderWizardStepContent(step)}</div>
            <div class="wizard-footer">
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${step > 1
                  ? `<button type="button" class="btn btn-outline" id="btn-step-back">← Previous</button>`
                  : `<button type="button" class="btn btn-ghost btn-sm" id="btn-reset-form">Reset</button>`}
                <button type="button" class="btn btn-secondary btn-sm" id="btn-save-profile">Save Profile</button>
              </div>
              ${step < 5
                ? `<button type="button" class="btn btn-primary btn-lg" id="btn-step-next">Save &amp; Continue →</button>`
                : `<button type="submit" class="btn btn-primary btn-lg" id="btn-find-submit">Find Eligible Scholarships →</button>`}
            </div>
          </div>
        </form>

        ${S.savedProfiles.length ? `
          <div class="quick-profiles">
            <span>Quick load saved profile:</span>
            ${S.savedProfiles.slice(0, 5).map((sp) => `<button type="button" class="chip" data-load-profile="${sp.id}">${esc(sp.label)}</button>`).join("")}
          </div>
        ` : ""}

        <section class="info-grid">
          <div class="info-panel">
            <h3>Frequently Asked Questions</h3>
            <details class="faq-item" open>
              <summary>How do I avoid missing official NSP or State last dates?</summary>
              <p>Every scholarship card shows the verified Starting Date, Official Last Date, and source portal. Open any scheme's Details modal and click "Check Live Site" to re-verify directly from the official URL.</p>
            </details>
            <details class="faq-item">
              <summary>Can I apply for both a Government and a Private scholarship?</summary>
              <p>Typically you cannot hold two government scholarships simultaneously (One-Scholarship Rule on NSP), whereas many private CSR trusts allow applying separately — always verify each provider's rule.</p>
            </details>
            <details class="faq-item">
              <summary>Are my login password and student profile kept safe?</summary>
              <p>Passwords are never stored in plain text — they use salted <code>scrypt</code> cryptographic hashing, and analytics views mask user emails automatically.</p>
            </details>
          </div>
          <div class="info-panel">
            <h3>Official Verification &amp; Scam Safety</h3>
            <ul class="safety-list">
              <li><strong>Never pay a fee or agent</strong> to apply for Indian Central or State government scholarships — all official applications on <code>scholarships.gov.in</code> and state portals are 100% free.</li>
              <li><strong>Always check the domain</strong> ends in <code>.gov.in</code>, <code>.nic.in</code>, or the company's verified official website before uploading Aadhaar or bank passbooks.</li>
              <li><strong>Complete Aadhaar NPCI seeding</strong> at your bank branch early so Direct Benefit Transfer (DBT) disbursements do not fail.</li>
              <li><strong>Cross-check institution verification dates</strong> — NSP typically keeps institute verification open ~15 days after the student submission deadline.</li>
            </ul>
          </div>
        </section>
      </div>
    `;
  }

  // ---------- View 2: Matched Results ----------
  function renderResults() {
    if (!S.matchData) {
      return `
        <div class="container">
          <div class="empty-state">
            <h3>No search run yet</h3>
            <p>Enter your student details first so we can match eligible Central, State, Private, and International scholarships.</p>
            <button class="btn btn-primary" type="button" data-nav="home">Fill Eligibility Form →</button>
          </div>
        </div>
      `;
    }

    const p = S.profile;
    const { counts, results, recommended_portals = [], google_links = [] } = S.matchData;
    const f = S.matchFilter;

    const filtered = results
      .filter((s) => f.tab === "all" || f.tab === "web" || s.type === f.tab)
      .filter((s) => f.status === "all" || s.eligibility_status === f.status)
      .filter((s) => {
        if (!f.deadline || f.deadline === "all") return true;
        const code = s.deadline_status?.code || "check";
        if (f.deadline === "open") return code === "open" || code === "closing_soon" || code === "rolling";
        return code === f.deadline;
      })
      .filter((s) => {
        if (!f.search.trim()) return true;
        const q = f.search.toLowerCase();
        return `${s.title} ${s.provider} ${s.portal_name} ${s.description}`.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        if (f.sort === "title") return a.title.localeCompare(b.title);
        if (f.sort === "type") return a.type.localeCompare(b.type) || b.match_score - a.match_score;
        return b.match_score - a.match_score;
      });

    const summaryChips = [
      p.full_name || null,
      p.country,
      p.state && p.state !== "All" ? p.state : "All States",
      (S.options.levels.find((l) => l.value === p.level)?.label || p.level).split(" (")[0],
      p.stream !== "Any" ? p.stream : null,
      p.category,
      p.gender !== "All" ? p.gender : null,
      p.annual_income ? `≤ ${p.currency} ${Number(p.annual_income).toLocaleString()}` : null,
      p.pct_10 ? `10th: ${p.pct_10}%` : null,
      p.pct_12 ? `12th: ${p.pct_12}%` : null,
      p.percentage ? `Latest: ${p.percentage}%` : null,
    ].filter(Boolean);

    return `
      <div class="container fade-in">
        <div class="page-header">
          <div>
            <h1>Your Matched Scholarships</h1>
            <p>Tailored Central, State, Private/NGO &amp; International schemes ranked by eligibility match.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" type="button" id="btn-print-results">Print / PDF</button>
            <button class="btn btn-outline btn-sm" type="button" id="btn-save-profile-results">Save Profile</button>
            <button class="btn btn-primary btn-sm" type="button" data-nav="home">Edit Details</button>
          </div>
        </div>

        <div class="summary-bar">
          <div class="summary-chips">
            ${summaryChips.map((c) => `<span class="summary-chip">${esc(c)}</span>`).join("")}
          </div>
          <button class="btn btn-ghost btn-sm" type="button" id="btn-jump-web">Search Google &amp; Live Web ↗</button>
        </div>

        <div class="kpi-grid">
          <div class="kpi-card ${f.tab === "all" && f.status === "all" ? "active" : ""}" data-kpi="all">
            <div class="kpi-val">${counts.total}</div>
            <div class="kpi-label">Total Matched</div>
          </div>
          <div class="kpi-card ${f.status === "eligible" ? "active" : ""}" data-kpi="eligible">
            <div class="kpi-val" style="color:var(--success);">${counts.eligible}</div>
            <div class="kpi-label">Eligible Now</div>
          </div>
          <div class="kpi-card ${f.tab === "central" ? "active" : ""}" data-kpi="central">
            <div class="kpi-val">${counts.central}</div>
            <div class="kpi-label">Central Govt</div>
          </div>
          <div class="kpi-card ${f.tab === "state" ? "active" : ""}" data-kpi="state">
            <div class="kpi-val">${counts.state}</div>
            <div class="kpi-label">State Govt</div>
          </div>
          <div class="kpi-card ${f.tab === "private" ? "active" : ""}" data-kpi="private">
            <div class="kpi-val">${counts.private}</div>
            <div class="kpi-label">Private / NGO</div>
          </div>
          <div class="kpi-card ${f.tab === "international" ? "active" : ""}" data-kpi="international">
            <div class="kpi-val">${counts.international}</div>
            <div class="kpi-label">International</div>
          </div>
        </div>

        ${(() => {
          const estTotal = estimateFundingINR(results.filter((r) => r.eligibility_status === "eligible"));
          return estTotal > 0 ? `
            <div class="funding-banner">
              <div>
                <span>Estimated combined annual benefit across eligible INR schemes</span>
                <strong>Up to ₹${estTotal.toLocaleString()}</strong>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                <span style="max-width:260px;">Note: Individual govt schemes cannot usually be combined — verify each rule.</span>
                <button type="button" class="btn btn-glass btn-sm" id="btn-share-summary">Copy Summary</button>
              </div>
            </div>
          ` : "";
        })()}

        ${recommended_portals.length ? `
          <section class="portal-banner">
            <div class="portal-banner-head">
              <h2>Your Official Government &amp; Scholarship Portals (${esc(p.state !== "All" ? p.state + " + " + p.country : p.country)})</h2>
              <button class="btn btn-ghost btn-sm" type="button" data-nav="portals">All Portals →</button>
            </div>
            <div class="portal-strip">
              ${recommended_portals.slice(0, 6).map((pt) => `
                <a class="portal-mini" href="${esc(safeUrl(pt.url))}" target="_blank" rel="noopener noreferrer">
                  <div class="portal-mini-top">
                    <span class="badge badge-${esc(pt.region_type)}">${esc(typeLabel(pt.region_type))}</span>
                    <span style="font-size:0.75rem;color:var(--text-soft);">↗</span>
                  </div>
                  <span class="portal-mini-title">${esc(pt.name)}</span>
                  <span class="portal-mini-url">${esc(pt.url.replace(/^https?:\/\//, ""))}</span>
                </a>
              `).join("")}
            </div>
          </section>
        ` : ""}

        <div class="toolbar">
          <div class="tab-row">
            ${[
              { id: "all", label: `All (${counts.total})` },
              { id: "central", label: `Central (${counts.central})` },
              { id: "state", label: `State (${counts.state})` },
              { id: "private", label: `Private & NGO (${counts.private})` },
              { id: "international", label: `International (${counts.international})` },
              { id: "web", label: "Web & Google Results" },
            ].map((t) => `<button type="button" class="tab-btn ${f.tab === t.id ? "active" : ""}" data-result-tab="${t.id}">${esc(t.label)}</button>`).join("")}
          </div>
          ${f.tab !== "web" ? `
            <div class="filter-controls">
              <input id="res-search" class="input" type="search" placeholder="Filter schemes…" value="${esc(f.search)}" />
              <select id="res-status" class="select">
                <option value="all" ${f.status === "all" ? "selected" : ""}>All Match Levels</option>
                <option value="eligible" ${f.status === "eligible" ? "selected" : ""}>Eligible Only</option>
                <option value="almost_eligible" ${f.status === "almost_eligible" ? "selected" : ""}>Almost Eligible</option>
              </select>
              <select id="res-deadline" class="select">
                <option value="all" ${f.deadline === "all" ? "selected" : ""}>All Deadlines</option>
                <option value="open" ${f.deadline === "open" ? "selected" : ""}>Open Now &amp; Rolling</option>
                <option value="closing_soon" ${f.deadline === "closing_soon" ? "selected" : ""}>Closing Soon (≤14d)</option>
              </select>
              <select id="res-sort" class="select">
                <option value="score" ${f.sort === "score" ? "selected" : ""}>Sort: Best Match</option>
                <option value="type" ${f.sort === "type" ? "selected" : ""}>Sort: Category</option>
                <option value="title" ${f.sort === "title" ? "selected" : ""}>Sort: A–Z</option>
              </select>
              <div class="view-toggle" aria-label="View mode">
                <button type="button" class="${S.resultsView === "grid" ? "active" : ""}" data-res-view="grid">Grid</button>
                <button type="button" class="${S.resultsView === "table" ? "active" : ""}" data-res-view="table">Table</button>
              </div>
            </div>
          ` : ""}
        </div>

        ${f.tab === "web" ? renderEmbeddedWebSection(google_links) : (
          filtered.length
            ? (S.resultsView === "table"
                ? scholarshipTable(filtered, true)
                : `<div class="card-grid">${filtered.map((s) => scholarshipCard(s, true)).join("")}</div>`)
            : `<div class="empty-state">
                <h3>No schemes match this filter</h3>
                <p>Try clearing your filter, enabling "Almost Eligible", or running a live Google &amp; Web search to uncover more scholarships.</p>
                <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
                  <button class="btn btn-outline" type="button" id="btn-clear-res-filters">Reset Filters</button>
                  <button class="btn btn-primary" type="button" id="btn-switch-web">Open Web &amp; Google Search</button>
                </div>
              </div>`
        )}
      </div>
    `;
  }

  function renderEmbeddedWebSection(googleLinks) {
    const d = S.discoverData;
    return `
      <div>
        <div class="notice-bar" style="justify-content:space-between;flex-wrap:wrap;">
          <span>${esc(d ? d.notice : "Fetch live scholarship results from the web alongside tailored one-click Google Search packs for your exact profile.")}</span>
          <button class="btn btn-primary btn-sm" type="button" id="btn-run-live-discover" ${S.discoverLoading ? "disabled" : ""}>
            ${S.discoverLoading ? "Searching…" : d ? "Refresh Live Results" : "Fetch Live Web Results"}
          </button>
        </div>

        <h3 style="margin:0 0 12px;font-size:1rem;">Smart One-Click Google Search Packs</h3>
        <div class="google-pack-grid">
          ${(d?.google_links || googleLinks || []).map(googlePackCard).join("")}
        </div>

        ${S.discoverLoading ? `
          <div class="loading-shell" style="padding:48px 0;">
            <div class="spinner"></div>
            <p>Searching live web sources for your profile…</p>
          </div>
        ` : d && d.results?.length ? `
          <h3 style="margin:0 0 12px;font-size:1rem;">Live Results — ${esc(d.provider)} (${d.results.length})</h3>
          <div class="web-result-list">
            ${d.results.map(webResultCard).join("")}
          </div>
        ` : d ? `
          <div class="empty-state">
            <h3>No inline live results returned</h3>
            <p>Use any of the tailored Google Search packs above to view every private, corporate, NGO, and government scholarship live on Google.</p>
          </div>
        ` : ""}
      </div>
    `;
  }

  // ---------- View 3: Browse All Scholarships ----------
  function renderBrowse() {
    const bf = S.browseFilter;
    const countries = ["All", ...Object.keys(S.options.countries)];
    return `
      <div class="container fade-in">
        <div class="page-header">
          <div>
            <h1>Browse All Scholarships</h1>
            <p>Explore the entire verified &amp; community database across Central, State, Private/NGO, and Global programmes.</p>
          </div>
          <button class="btn btn-primary btn-sm" type="button" id="btn-browse-add">+ Add Scholarship</button>
        </div>

        <div class="toolbar">
          <div class="tab-row">
            ${[
              { id: "all", label: "All Types" },
              { id: "central", label: "Central Govt" },
              { id: "state", label: "State Govt" },
              { id: "private", label: "Private & NGO" },
              { id: "international", label: "International" },
            ].map((t) => `<button type="button" class="tab-btn ${bf.type === t.id ? "active" : ""}" data-browse-type="${t.id}">${esc(t.label)}</button>`).join("")}
          </div>
          <div class="filter-controls">
            <input id="browse-q" class="input" type="search" placeholder="Search name, provider, state…" value="${esc(bf.q)}" />
            <select id="browse-country" class="select">
              ${countries.map((c) => `<option value="${esc(c)}" ${bf.country === c ? "selected" : ""}>${esc(c === "All" ? "All Countries" : c)}</option>`).join("")}
            </select>
            <select id="browse-level" class="select">
              <option value="All">All Levels</option>
              ${S.options.levels.map((lv) => `<option value="${esc(lv.value)}" ${bf.level === lv.value ? "selected" : ""}>${esc(lv.label.split(" (")[0])}</option>`).join("")}
            </select>
            <div class="view-toggle" aria-label="View mode">
              <button type="button" class="${S.browseView === "grid" ? "active" : ""}" data-browse-view="grid">Grid</button>
              <button type="button" class="${S.browseView === "table" ? "active" : ""}" data-browse-view="table">Table</button>
            </div>
          </div>
        </div>

        ${S.browseData.length
          ? `<p style="font-size:0.84rem;color:var(--text-muted);margin:0 0 14px;">Showing <strong>${S.browseData.length}</strong> schemes</p>
             ${S.browseView === "table" ? scholarshipTable(S.browseData, false) : `<div class="card-grid">${S.browseData.map((s) => scholarshipCard(s, false)).join("")}</div>`}`
          : `<div class="empty-state">
              <h3>No scholarships found</h3>
              <p>Try broadening your keyword or selecting a different category.</p>
              <button class="btn btn-outline" type="button" id="btn-browse-reset">Show All</button>
            </div>`
        }
      </div>
    `;
  }

  // ---------- View 4: Official Portals Directory ----------
  function renderPortals() {
    const pf = S.portalFilter;
    return `
      <div class="container fade-in">
        <div class="page-header">
          <div>
            <h1>Official Scholarship Portals</h1>
            <p>Direct verified links to Indian Central Ministries, all 28 States &amp; 8 Union Territories, trusted CSR aggregators, and global student aid hubs.</p>
          </div>
        </div>

        <div class="toolbar">
          <div class="tab-row">
            ${[
              { id: "all", label: "All Portals" },
              { id: "central", label: "Central Govt" },
              { id: "state", label: "States & UTs" },
              { id: "private", label: "Private Aggregators" },
              { id: "international", label: "Global / Abroad" },
            ].map((t) => `<button type="button" class="tab-btn ${pf.type === t.id ? "active" : ""}" data-portal-type="${t.id}">${esc(t.label)}</button>`).join("")}
          </div>
          <div class="filter-controls">
            <input id="portal-q" class="input" type="search" placeholder="Search state or portal…" value="${esc(pf.q)}" />
          </div>
        </div>

        ${S.portalsData.length
          ? `<p style="font-size:0.84rem;color:var(--text-muted);margin:0 0 14px;">Showing <strong>${S.portalsData.length}</strong> official portals</p>
             <div class="portal-grid">${S.portalsData.map(portalCard).join("")}</div>`
          : `<div class="empty-state"><h3>No matching portal found</h3><p>Clear your search to browse all verified portals.</p></div>`
        }
      </div>
    `;
  }

  // ---------- View 5: Live Web & Google Search Hub ----------
  function renderDiscover() {
    const d = S.discoverData;
    const defaultQuery = S.discoverQuery || "";
    const links = d?.google_links || S.matchData?.google_links || [];

    return `
      <div class="container fade-in">
        <div class="page-header">
          <div>
            <h1>Web &amp; Google Scholarship Search</h1>
            <p>Discover every private, corporate, NGO, trust, and newly launched scholarship across Google and the live web from one place.</p>
          </div>
        </div>

        <div class="search-bar-card">
          <form id="discover-form" class="search-box-row">
            <input
              id="discover-input"
              class="input"
              type="search"
              placeholder="e.g. private engineering scholarship for OBC girls 2026 India"
              value="${esc(defaultQuery)}"
            />
            <button class="btn btn-primary" type="submit" ${S.discoverLoading ? "disabled" : ""}>
              ${S.discoverLoading ? "Searching…" : "Search Live Web"}
            </button>
            <button class="btn btn-outline" type="button" id="btn-discover-profile">
              Use My Profile
            </button>
          </form>
          <div class="source-filter-row">
            ${[
              ["all", "All Web & Google"],
              ["buddy4study", "Buddy4Study"],
              ["vidyasaarathi", "Vidyasaarathi"],
              ["nsp", "NSP (scholarships.gov.in)"],
              ["myscheme", "myScheme.gov.in"],
              ["isti", "ISTI STEM"],
              ["private", "Private / CSR / NGO"],
              ["international", "Study Abroad"],
            ].map(([val, lbl]) => `
              <button type="button" class="chip ${(S.discoverSource || "all") === val ? "active" : ""}" data-disc-source="${val}">${lbl}</button>
            `).join("")}
          </div>
          <p style="margin:10px 0 0;font-size:0.8rem;color:var(--text-soft);">
            Multi-source discovery across Buddy4Study, Vidyasaarathi, NSP, myScheme, ISTI, Private CSR &amp; Google (add <code>GOOGLE_API_KEY</code> + <code>GOOGLE_CSE_ID</code> or <code>SERPAPI_KEY</code> in <code>.env</code> for live Google JSON API).
          </p>
        </div>

        ${d ? `<div class="notice-bar">${esc(d.notice)}</div>` : ""}

        ${S.discoverLoading ? `
          <div class="loading-shell" style="padding:52px 0;">
            <div class="spinner"></div>
            <p>Fetching live scholarship listings…</p>
          </div>
        ` : d && d.results?.length ? `
          <h2 style="font-size:1.05rem;margin:0 0 12px;">Live Results from ${esc(d.provider)} · Query: <em>${esc(d.query)}</em></h2>
          <div class="web-result-list" style="margin-bottom:28px;">
            ${d.results.map(webResultCard).join("")}
          </div>
        ` : ""}

        <h2 style="font-size:1.05rem;margin:0 0 12px;">One-Click Google Search Packs (All Scholarships on Google)</h2>
        ${links.length ? `
          <div class="google-pack-grid">${links.map(googlePackCard).join("")}</div>
        ` : `
          <div class="empty-state">
            <h3>Search or load your profile</h3>
            <p>Click <strong>Use My Profile</strong> above or enter a custom keyword to generate live web results and Google Search packs.</p>
          </div>
        `}
      </div>
    `;
  }

  // ---------- Funding Estimator, ICS Calendar & New Views ----------
  function estimateFundingINR(items) {
    let total = 0;
    for (const s of items) {
      const txt = String(s.award_amount || "");
      if (!txt.includes("₹")) continue;
      // Extract largest INR figure per scheme conservatively
      const nums = [];
      for (const m of txt.matchAll(/₹\s*([\d,]+(?:\.\d+)?)\s*(lakh|l|k)?/gi)) {
        let v = parseFloat(m[1].replace(/,/g, ""));
        const unit = (m[2] || "").toLowerCase();
        if (unit === "lakh" || unit === "l") v *= 100000;
        else if (unit === "k") v *= 1000;
        if (v > 0 && v <= 2000000) nums.push(v);
      }
      if (nums.length) total += Math.min(200000, Math.max(...nums));
    }
    return Math.round(total);
  }

  function downloadICS(sch) {
    const endTxt = String(sch.apply_end_date || "");
    const m = endTxt.match(/(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
    const months = { jan:"01", feb:"02", mar:"03", apr:"04", may:"05", jun:"06", jul:"07", aug:"08", sep:"09", oct:"10", nov:"11", dec:"12" };
    let dtStamp = "20261231";
    if (m && months[m[2].slice(0, 3).toLowerCase()]) {
      dtStamp = `${m[3]}${months[m[2].slice(0, 3).toLowerCase()]}${m[1].padStart(2, "0")}`;
    }
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//ScholarshipFinder//Official Deadlines//EN",
      "BEGIN:VEVENT",
      `UID:${sch.id}@scholarshipfinder`,
      `DTSTART;VALUE=DATE:${dtStamp}`,
      `SUMMARY:Scholarship Last Date: ${sch.title}`,
      `DESCRIPTION:Apply before last date (${sch.apply_end_date}) at ${sch.official_url}`,
      `URL:${sch.official_url}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    downloadFile(ics, `${sch.id}-deadline.ics`, "text/calendar;charset=utf-8");
    showToast("Calendar reminder (.ics) downloaded!");
  }

  const VAULT_DOCS = [
    { key: "aadhaar_otr", label: "Aadhaar Card & NSP OTR ID" },
    { key: "npci_bank", label: "NPCI / Aadhaar-Seeded Bank Passbook" },
    { key: "income_cert", label: "Latest Family Income Certificate" },
    { key: "caste_cert", label: "Caste / Category / Minority Certificate" },
    { key: "domicile_cert", label: "Domicile / Residence Certificate" },
    { key: "mark_10", label: "Class 10 Board Marksheet" },
    { key: "mark_12", label: "Class 12 / Diploma Marksheet" },
    { key: "bonafide_fee", label: "College Bonafide & Fee Receipt" },
  ];

  function renderDeadlines() {
    const all = S.allQuickScholarships || [];
    const groups = [
      { title: "Closing Soon (Within 14 Days)", code: "closing_soon", items: all.filter((s) => s.deadline_status?.code === "closing_soon") },
      { title: "Open Now (Upcoming 2027 Deadlines)", code: "open", items: all.filter((s) => s.deadline_status?.code === "open") },
      { title: "Rolling / Year-Round Programmes", code: "rolling", items: all.filter((s) => s.deadline_status?.code === "rolling") },
      { title: "Check Official Portal / State Notice", code: "check", items: all.filter((s) => s.deadline_status?.code === "check").slice(0, 12) },
      { title: "Recently Closed (Prepare for Next Cycle)", code: "closed", items: all.filter((s) => s.deadline_status?.code === "closed") },
    ];
    return `
      <div class="container fade-in">
        <div class="page-header">
          <div>
            <h1>Official Deadline Timeline (2026–27)</h1>
            <p>Track closing dates chronologically and export one-click calendar reminders (<code>.ics</code>) so you never miss a last date.</p>
          </div>
          <button class="btn btn-primary btn-sm" type="button" data-nav="home">Check My Eligibility →</button>
        </div>
        ${groups.filter((g) => g.items.length).map((g) => `
          <section class="timeline-section reveal">
            <h2 class="timeline-head">
              <span class="deadline-badge ${g.code}">${g.items.length}</span>
              ${esc(g.title)}
            </h2>
            <div class="timeline-list">
              ${g.items.map((s) => `
                <article class="timeline-item ${g.code}">
                  <div style="flex:1;min-width:220px;">
                    <div class="sch-badges" style="margin-bottom:4px;">
                      <span class="badge badge-${esc(s.type)}">${esc(typeLabel(s.type))}</span>
                      <span style="font-size:0.74rem;color:var(--text-muted);">${esc(s.dates_source || s.portal_name)}</span>
                    </div>
                    <strong style="display:block;font-size:0.93rem;">${esc(s.title)}</strong>
                    <span style="font-size:0.8rem;color:var(--text-muted);">Start: ${esc(s.apply_start_date)} · <strong>Official Last Date: ${esc(s.apply_end_date)}</strong></span>
                  </div>
                  <div style="display:flex;gap:7px;flex-wrap:wrap;align-items:center;">
                    <span class="deadline-badge ${g.code}">${esc(s.deadline_status?.label || "")}</span>
                    ${(g.code === "closing_soon" || g.code === "open") ? `<button type="button" class="btn btn-outline btn-sm" data-action="download-ics" data-sch-id="${esc(s.id)}">+ Calendar</button>` : ""}
                    <button type="button" class="btn btn-secondary btn-sm" data-action="view-details" data-sch-id="${esc(s.id)}">Details</button>
                    <a class="btn btn-primary btn-sm" href="${esc(safeUrl(s.official_url))}" target="_blank" rel="noopener noreferrer">Apply ↗</a>
                  </div>
                </article>
              `).join("")}
            </div>
          </section>
        `).join("")}
      </div>
    `;
  }

  function renderHistory() {
    const h = S.historyData || { match_history: [], web_history: [], total: 0 };
    const isMatch = S.historyTab !== "web";
    return `
      <div class="container fade-in">
        <div class="page-header">
          <div>
            <h1>My Search History</h1>
            <p>Review every eligibility search and Google/Web query you ran, and re-run any search in one click.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" type="button" id="btn-refresh-history">↻ Refresh</button>
            <button class="btn btn-danger btn-sm" type="button" id="btn-clear-history" ${h.total ? "" : "disabled"}>Clear All History</button>
          </div>
        </div>

        <div class="toolbar">
          <div class="tab-row">
            <button type="button" class="tab-btn ${isMatch ? "active" : ""}" data-hist-tab="match">Eligibility Searches (${h.match_history.length})</button>
            <button type="button" class="tab-btn ${!isMatch ? "active" : ""}" data-hist-tab="web">Web &amp; Google Searches (${h.web_history.length})</button>
          </div>
        </div>

        ${isMatch ? (
          h.match_history.length ? `
            <div class="history-list">
              ${h.match_history.map((item) => {
                const pf = item.profile || {};
                const marks = [pf.pct_10 ? `10th: ${pf.pct_10}%` : "", pf.pct_12 ? `12th: ${pf.pct_12}%` : "", pf.percentage ? `Latest: ${pf.percentage}%` : ""].filter(Boolean).join(" · ");
                return `
                  <article class="history-card">
                    <div class="history-main">
                      <div class="sch-badges" style="margin-bottom:5px;">
                        <span class="badge badge-central">${esc(item.state !== "All" ? `${item.state}, ${item.country}` : item.country)}</span>
                        <span class="badge badge-state">${esc(item.level_label)}</span>
                        <span class="badge badge-private">${esc(item.category)}</span>
                        <span class="badge badge-eligible">${item.results_count} schemes matched</span>
                      </div>
                      <h3 class="history-title">${esc(pf.full_name ? `${pf.full_name} — ` : "")}${esc(pf.stream || "Any Stream")}${pf.keyword ? ` · "${esc(pf.keyword)}"` : ""}</h3>
                      <div class="history-meta">
                        ${marks ? `<span>${esc(marks)}</span>` : ""}
                        ${pf.annual_income ? `<span>Income ≤ ${esc(pf.currency || "INR")} ${Number(pf.annual_income).toLocaleString()}</span>` : ""}
                        <span>${esc(item.created_at)} UTC</span>
                      </div>
                    </div>
                    <div class="history-actions">
                      <button type="button" class="btn btn-primary btn-sm" data-rerun-history="${item.id}">↻ Search Again</button>
                      <button type="button" class="btn btn-outline btn-sm" data-delete-history="${item.id}" data-kind="match">Delete</button>
                    </div>
                  </article>
                `;
              }).join("")}
            </div>
          ` : `
            <div class="empty-state">
              <h3>No eligibility searches recorded yet</h3>
              <p>Complete the 5-step eligibility form once — every search will automatically be saved here so you can review or re-run it anytime.</p>
              <button class="btn btn-primary" type="button" data-nav="home">Start Eligibility Check</button>
            </div>
          `
        ) : (
          h.web_history.length ? `
            <div class="history-list">
              ${h.web_history.map((w) => `
                <article class="history-card">
                  <div class="history-main">
                    <div class="sch-badges" style="margin-bottom:5px;">
                      <span class="badge badge-web">${esc(w.provider || "Web Search")}</span>
                      <span class="badge badge-eligible">${w.results_count} results</span>
                    </div>
                    <h3 class="history-title">${esc(w.query)}</h3>
                    <div class="history-meta"><span>${esc(w.created_at)} UTC</span></div>
                  </div>
                  <div class="history-actions">
                    <button type="button" class="btn btn-primary btn-sm" data-rerun-web="${esc(w.query)}">↻ Run Again</button>
                    <a class="btn btn-outline btn-sm" href="https://www.google.com/search?q=${encodeURIComponent(w.query)}" target="_blank" rel="noopener noreferrer">Google ↗</a>
                    <button type="button" class="btn btn-ghost btn-sm" data-delete-history="${w.id}" data-kind="web">Delete</button>
                  </div>
                </article>
              `).join("")}
            </div>
          ` : `
            <div class="empty-state">
              <h3>No web searches yet</h3>
              <p>Run a search inside the Web Search tab to keep track of every custom Google or live web query you run.</p>
              <button class="btn btn-primary" type="button" data-nav="discover">Open Web Search</button>
            </div>
          `
        )}
      </div>
    `;
  }

  // ---------- View 6: Saved Bookmarks, Vault & Profiles ----------
  function renderSaved() {
    const doneDocs = VAULT_DOCS.filter((d) => Boolean(S.docVault[d.key])).length;
    const vaultPct = Math.round((doneDocs / VAULT_DOCS.length) * 100);
    const circ = 2 * Math.PI * 40;
    const offset = circ * (1 - vaultPct / 100);

    return `
      <div class="container fade-in">
        <div class="page-header">
          <div>
            <h1>Saved, Profiles &amp; Document Vault</h1>
            <p>Synced to the backend SQLite database ${S.user ? `for ${esc(S.user.email)}` : "(stored for this browser — sign in to sync across devices)"}.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" type="button" id="btn-export-csv" ${S.bookmarks.length ? "" : "disabled"}>Export CSV</button>
            <button class="btn btn-outline btn-sm" type="button" id="btn-export-json" ${S.bookmarks.length ? "" : "disabled"}>Export JSON</button>
          </div>
        </div>

        <section class="vault-card">
          <div class="ring-wrap">
            <svg viewBox="0 0 96 96">
              <circle cx="48" cy="48" r="40" fill="none" stroke="var(--border)" stroke-width="8" />
              <circle cx="48" cy="48" r="40" fill="none" stroke="var(--primary)" stroke-width="8" stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" />
            </svg>
            <span class="ring-pct">${vaultPct}%</span>
          </div>
          <div>
            <h3 style="margin:0 0 4px;font-size:1rem;">Document Readiness Vault (${doneDocs}/${VAULT_DOCS.length} ready)</h3>
            <p style="margin:0 0 10px;font-size:0.82rem;color:var(--text-muted);">Tick each essential document once scanned &amp; verified — progress saves automatically in your browser.</p>
            <div class="tag-grid">
              ${VAULT_DOCS.map((d) => `
                <label class="check-pill ${S.docVault[d.key] ? "checked" : ""}">
                  <input type="checkbox" class="vault-chk" data-vault-key="${d.key}" ${S.docVault[d.key] ? "checked" : ""} />
                  <span>${esc(d.label)}</span>
                </label>
              `).join("")}
            </div>
          </div>
        </section>

        <h2 style="font-size:1.05rem;margin:0 0 12px;">Saved Student Profiles (${S.savedProfiles.length})</h2>
        ${S.savedProfiles.length ? `
          <div class="profile-grid">
            ${S.savedProfiles.map((sp) => {
              const marks = [sp.profile.pct_10 ? `10th: ${sp.profile.pct_10}%` : "", sp.profile.pct_12 ? `12th: ${sp.profile.pct_12}%` : "", sp.profile.percentage ? `Latest: ${sp.profile.percentage}%` : ""].filter(Boolean).join(" · ");
              return `
              <div class="profile-card">
                <h4>${esc(sp.label)}</h4>
                <p>${esc(sp.profile.country)} · ${esc(sp.profile.state)} · ${esc(sp.profile.category)} · ${esc((S.options.levels.find((l) => l.value === sp.profile.level)?.label || sp.profile.level).split(" (")[0])}${marks ? `<br />${esc(marks)}` : ""}</p>
                <div style="display:flex;gap:8px;margin-top:auto;">
                  <button class="btn btn-primary btn-sm" type="button" data-load-profile="${sp.id}">Load &amp; Match</button>
                  <button class="btn btn-ghost btn-sm" type="button" data-delete-profile="${sp.id}">Delete</button>
                </div>
              </div>
              `;
            }).join("")}
          </div>
        ` : `<p style="color:var(--text-muted);font-size:0.9rem;margin:0 0 28px;">No saved profiles yet. Save one from the Eligibility Matcher form to reuse later.</p>`}

        <h2 style="font-size:1.05rem;margin:0 0 12px;">Bookmarked Scholarships (${S.bookmarks.length})</h2>
        ${S.bookmarks.length ? `
          <div class="web-result-list">
            ${S.bookmarks.map((b) => `
              <article class="web-result-card">
                <div style="flex:1;min-width:0;">
                  <div class="sch-badges" style="margin-bottom:6px;">
                    <span class="badge badge-${esc(b.type || "private")}">${esc(typeLabel(b.type))}</span>
                    <span class="badge badge-web">${b.item_kind === "web" ? "Web Result" : "Database Scheme"}</span>
                  </div>
                  <a class="web-result-title" href="${esc(safeUrl(b.url))}" target="_blank" rel="noopener noreferrer">${esc(b.title)} ↗</a>
                  <p class="web-result-snippet">${esc(b.provider)} ${b.award_amount ? "· " + esc(b.award_amount) : ""} ${b.deadline_window ? "· " + esc(b.deadline_window) : ""}</p>
                </div>
                <div style="display:flex;gap:8px;flex-shrink:0;">
                  <a class="btn btn-primary btn-sm" href="${esc(safeUrl(b.url))}" target="_blank" rel="noopener noreferrer">Apply ↗</a>
                  <button class="btn btn-outline btn-sm" type="button" data-remove-bookmark="${b.id}">Remove</button>
                </div>
              </article>
            `).join("")}
          </div>
        ` : `
          <div class="empty-state">
            <h3>No bookmarked scholarships yet</h3>
            <p>Click the bookmark icon on any scholarship card or live web result to keep track of deadlines here.</p>
            <button class="btn btn-primary" type="button" data-nav="home">Find Scholarships</button>
          </div>
        `}
      </div>
    `;
  }

  // ---------- View 7: Live Database & Active Users Dashboard ----------
  function renderBarList(items, emptyText) {
    if (!items || !items.length) {
      return `<p style="color:var(--text-soft);font-size:0.84rem;margin:0;">${esc(emptyText)}</p>`;
    }
    const maxVal = Math.max(...items.map((i) => i.count), 1);
    return `<div class="bar-list">${items.map((item) => `
      <div class="bar-row">
        <div class="bar-row-top">
          <span>${esc(item.label)}</span>
          <strong>${item.count}</strong>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(6, Math.round((item.count / maxVal) * 100))}%"></div></div>
      </div>
    `).join("")}</div>`;
  }

  function renderDashboard() {
    const a = S.analyticsData;
    if (!a) {
      return `<div class="container loading-shell"><div class="spinner"></div><p>Loading live SQLite database stats…</p></div>`;
    }
    const sm = a.summary;
    return `
      <div class="container fade-in">
        <div class="page-header">
          <div>
            <h1>Database &amp; Live Activity</h1>
            <p>Real-time SQLite counts showing active visitors, registered accounts, saved student profiles, and search trends.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" type="button" id="btn-export-analytics">Export JSON</button>
            <button class="btn btn-primary btn-sm" type="button" id="btn-refresh-analytics">↻ Refresh Live Stats</button>
          </div>
        </div>

        <div class="dash-kpi-grid">
          <div class="dash-kpi">
            <div class="dash-kpi-label"><span class="live-dot"></span> Active People Now</div>
            <div class="dash-kpi-val" style="color:var(--success-text);">${sm.active_now}</div>
            <div class="dash-kpi-sub">Seen in last 15 minutes</div>
          </div>
          <div class="dash-kpi">
            <div class="dash-kpi-label">Active Last 24 Hours</div>
            <div class="dash-kpi-val">${sm.active_24h}</div>
            <div class="dash-kpi-sub">${sm.total_visitors} total unique visitors</div>
          </div>
          <div class="dash-kpi">
            <div class="dash-kpi-label">Student Profiles Made</div>
            <div class="dash-kpi-val" style="color:var(--primary);">${sm.total_profiles}</div>
            <div class="dash-kpi-sub">Saved inside SQLite DB</div>
          </div>
          <div class="dash-kpi">
            <div class="dash-kpi-label">Registered Accounts</div>
            <div class="dash-kpi-val">${sm.total_users}</div>
            <div class="dash-kpi-sub">Password hashes protected (scrypt)</div>
          </div>
          <div class="dash-kpi">
            <div class="dash-kpi-label">Total Searches Run</div>
            <div class="dash-kpi-val">${sm.total_matches}</div>
            <div class="dash-kpi-sub">+ ${sm.total_web_searches || 0} live web searches</div>
          </div>
          <div class="dash-kpi">
            <div class="dash-kpi-label">Saved Bookmarks</div>
            <div class="dash-kpi-val">${sm.total_bookmarks}</div>
            <div class="dash-kpi-sub">Schemes &amp; web links saved</div>
          </div>
          <div class="dash-kpi">
            <div class="dash-kpi-label">Scholarship Schemes</div>
            <div class="dash-kpi-val">${sm.total_scholarships}</div>
            <div class="dash-kpi-sub">${sm.community_added} community added</div>
          </div>
          <div class="dash-kpi">
            <div class="dash-kpi-label">Official Portals</div>
            <div class="dash-kpi-val">${sm.total_portals}</div>
            <div class="dash-kpi-sub">Central, 36 States/UTs &amp; Global</div>
          </div>
        </div>

        <div class="dash-charts-grid">
          <div class="dash-panel">
            <h3>Top States Searched</h3>
            ${renderBarList(a.top_states, "Run a match to populate state trends.")}
          </div>
          <div class="dash-panel">
            <h3>Searches by Category</h3>
            ${renderBarList(a.by_category, "No category data recorded yet.")}
          </div>
          <div class="dash-panel">
            <h3>Searches by Standard / Level</h3>
            ${renderBarList(a.by_level, "No education-level data yet.")}
          </div>
        </div>

        <div class="dash-tables-grid">
          <section class="dash-panel">
            <h3>Recent Active Visitors (${a.active_sessions.length})</h3>
            <div class="table-scroll">
              <table class="db-table">
                <thead><tr><th>Visitor ID</th><th>Type</th><th>Last Page</th><th>Location</th><th>Last Seen (UTC)</th></tr></thead>
                <tbody>
                  ${a.active_sessions.length ? a.active_sessions.map((v) => `
                    <tr>
                      <td><code>${esc(v.visitor_id)}</code></td>
                      <td><span class="badge ${v.kind === "Registered User" ? "badge-eligible" : "badge-web"}">${esc(v.kind)}</span></td>
                      <td>${esc(v.last_page)}</td>
                      <td>${esc(v.location)}</td>
                      <td>${esc(v.last_seen_at)}</td>
                    </tr>
                  `).join("") : `<tr><td colspan="5" style="color:var(--text-soft);">No visitor sessions yet.</td></tr>`}
                </tbody>
              </table>
            </div>
          </section>

          <section class="dash-panel">
            <h3>Saved Student Profiles (${a.recent_profiles.length})</h3>
            <div class="table-scroll">
              <table class="db-table">
                <thead><tr><th>Profile Label</th><th>Location</th><th>Level</th><th>Category</th><th>10th / 12th %</th><th>Created (UTC)</th></tr></thead>
                <tbody>
                  ${a.recent_profiles.length ? a.recent_profiles.map((pf) => `
                    <tr>
                      <td><strong>${esc(pf.label)}</strong></td>
                      <td>${esc(pf.state !== "All" ? `${pf.state}, ${pf.country}` : pf.country)}</td>
                      <td>${esc(pf.level)}</td>
                      <td><span class="badge badge-state">${esc(pf.category)}</span></td>
                      <td>${esc([pf.pct_10 ? `${pf.pct_10}%` : "—", pf.pct_12 ? `${pf.pct_12}%` : "—"].join(" / "))}</td>
                      <td>${esc(pf.created_at)}</td>
                    </tr>
                  `).join("") : `<tr><td colspan="6" style="color:var(--text-soft);">No saved student profiles yet. Click "Save Profile" in the form to create one.</td></tr>`}
                </tbody>
              </table>
            </div>
          </section>

          <section class="dash-panel">
            <h3>Registered Accounts (${a.recent_users.length})</h3>
            <div class="table-scroll">
              <table class="db-table">
                <thead><tr><th>Name</th><th>Email (Masked)</th><th>Joined (UTC)</th></tr></thead>
                <tbody>
                  ${a.recent_users.length ? a.recent_users.map((u) => `
                    <tr>
                      <td><strong>${esc(u.name)}</strong></td>
                      <td>${esc(u.email_masked)}</td>
                      <td>${esc(u.created_at)}</td>
                    </tr>
                  `).join("") : `<tr><td colspan="3" style="color:var(--text-soft);">No registered accounts yet.</td></tr>`}
                </tbody>
              </table>
            </div>
          </section>

          <section class="dash-panel">
            <h3>Recent Eligibility Searches (${a.recent_matches.length})</h3>
            <div class="table-scroll">
              <table class="db-table">
                <thead><tr><th>Location</th><th>Level</th><th>Category</th><th>Matches Found</th><th>Time (UTC)</th></tr></thead>
                <tbody>
                  ${a.recent_matches.length ? a.recent_matches.map((m) => `
                    <tr>
                      <td>${esc(m.state !== "All" ? `${m.state}, ${m.country}` : m.country)}</td>
                      <td>${esc(m.level)}</td>
                      <td>${esc(m.category)}</td>
                      <td><strong>${m.results_count}</strong></td>
                      <td>${esc(m.created_at)}</td>
                    </tr>
                  `).join("") : `<tr><td colspan="5" style="color:var(--text-soft);">No eligibility searches recorded yet.</td></tr>`}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    `;
  }

  // ---------- Modals ----------
  async function openScholarshipModal(id) {
    let sch =
      S.matchData?.results?.find((x) => x.id === id) ||
      S.browseData?.find((x) => x.id === id);
    if (!sch) {
      try {
        sch = await Api.getScholarship(id);
      } catch (err) {
        showToast(err.message);
        return;
      }
    }
    const saved = window.SFComponents.isBookmarked(sch.id);
    const url = safeUrl(sch.official_url);

    openModal(`
      <div class="modal-header">
        <div>
          <div class="sch-badges">
            <span class="badge badge-${esc(sch.type)}">${esc(typeLabel(sch.type))}</span>
            ${sch.eligibility_status ? `<span class="badge badge-${esc(sch.eligibility_status)}">${esc(statusLabel(sch.eligibility_status))} · ${sch.match_score}%</span>` : ""}
            ${sch.source_status === "community" ? `<span class="badge badge-community">Community Submitted</span>` : ""}
          </div>
          <h2>${esc(sch.title)}</h2>
          <p class="sch-provider" style="margin-top:4px;">${esc(sch.provider)} · ${esc(sch.portal_name)}</p>
        </div>
        <button class="icon-btn" type="button" data-action="close-modal" aria-label="Close">✕</button>
      </div>

      <p style="margin:0 0 16px;font-size:0.93rem;color:var(--text-muted);">${esc(sch.description)}</p>

      <div class="sch-meta">
        <div class="meta-item">
          <span class="meta-label">Award / Benefit</span>
          <span class="meta-value">${esc(sch.award_amount)}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Application Cycle</span>
          <span class="meta-value">${esc(sch.deadline_window)}</span>
        </div>
      </div>

      ${(() => {
        const ds = sch.deadline_status || { code: "check", label: "Check Official Site" };
        return `
          <div class="date-bar-wrap" style="margin-top:10px;">
            <div class="sch-dates-bar">
              <div class="date-pill start">
                <span>Starting Date to Apply</span>
                <strong>${esc(sch.apply_start_date || "Check official portal")}</strong>
              </div>
              <div class="date-pill end is-${esc(ds.code)}">
                <span>Official Last Date to Apply</span>
                <strong>${esc(sch.apply_end_date || sch.deadline_window || "Check official portal")}</strong>
              </div>
            </div>
            <div class="date-bar-meta" style="flex-wrap:wrap;">
              <span>${esc(sch.dates_source ? `Source: ${sch.dates_source}` : "Verify final date on official portal")}${sch.dates_checked_at ? ` · Checked ${esc(sch.dates_checked_at)}` : ""}</span>
              <span style="display:flex;align-items:center;gap:8px;">
                <span class="deadline-badge ${esc(ds.code)}">${esc(ds.label)}</span>
                <button class="btn btn-ghost btn-sm" type="button" style="padding:3px 9px;font-size:0.74rem;" data-action="sync-dates" data-sch-id="${esc(sch.id)}">↻ Check Live Site</button>
              </span>
            </div>
          </div>
        `;
      })()}

      ${Array.isArray(sch.checks) && sch.checks.length ? `
        <div class="modal-section">
          <h3>Your Eligibility Check Breakdown</h3>
          <div class="check-list">
            ${sch.checks.map((c) => `
              <div class="check-row ${esc(c.status)}">
                ${statusIcon(c.status)}
                <div>
                  <strong>${esc(c.criterion)}</strong>
                  <span>${esc(c.detail)}</span>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      ` : ""}

      <div class="modal-section">
        <h3>Official Eligibility Criteria</h3>
        <ul class="criteria-preview" style="gap:7px;">
          ${(sch.eligibility_summary || []).map((line) => `<li><span class="dot-check dot-pass">✓</span><span>${esc(line)}</span></li>`).join("")}
        </ul>
      </div>

      <div class="modal-section">
        <h3>Required Documents Checklist</h3>
        <div class="doc-checklist">
          ${(sch.documents || []).map((doc) => `
            <label class="check-pill">
              <input type="checkbox" />
              <span>${esc(doc)}</span>
            </label>
          `).join("")}
        </div>
      </div>

      <div class="modal-footer">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-outline btn-sm" type="button" data-action="copy-url" data-url="${esc(url)}">Copy Link</button>
          <button
            class="btn btn-outline btn-sm"
            type="button"
            data-action="toggle-bookmark"
            data-kind="scholarship"
            data-key="${esc(sch.id)}"
            data-title="${esc(sch.title)}"
            data-provider="${esc(sch.provider)}"
            data-url="${esc(url)}"
            data-type="${esc(sch.type)}"
            data-award="${esc(sch.award_amount)}"
            data-deadline="${esc(sch.deadline_window)}"
          >${saved ? "Saved ✓" : "Save Scholarship"}</button>
          ${sch.source_status === "community" ? `<button class="btn btn-danger btn-sm" type="button" data-action="delete-community" data-sch-id="${esc(sch.id)}">Delete</button>` : ""}
        </div>
        <a class="btn btn-primary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open Official Website ↗</a>
      </div>
    `);
  }

  function openAddSchemeModal() {
    openModal(`
      <div class="modal-header">
        <div>
          <span class="badge badge-community">Community Contribution</span>
          <h2>Add a Scholarship Scheme</h2>
        </div>
        <button class="icon-btn" type="button" data-action="close-modal" aria-label="Close">✕</button>
      </div>
      <form id="add-scheme-form">
        <div class="form-grid">
          <div class="field span-2">
            <label for="ns-title">Scholarship Name *</label>
            <input id="ns-title" class="input" required placeholder="e.g. XYZ Foundation Merit Scholarship" />
          </div>
          <div class="field">
            <label for="ns-provider">Provider / Ministry *</label>
            <input id="ns-provider" class="input" required placeholder="e.g. XYZ Foundation" />
          </div>
          <div class="field">
            <label for="ns-type">Type *</label>
            <select id="ns-type" class="select">
              <option value="private">Private / Corporate / NGO</option>
              <option value="central">Central Government</option>
              <option value="state">State Government</option>
              <option value="international">International</option>
            </select>
          </div>
          <div class="field">
            <label for="ns-country">Country</label>
            <select id="ns-country" class="select">
              ${Object.keys(S.options.countries).map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
              <option value="International">International</option>
            </select>
          </div>
          <div class="field">
            <label for="ns-state">States (comma separated or All)</label>
            <input id="ns-state" class="input" value="All" placeholder="All or Maharashtra, Gujarat" />
          </div>
          <div class="field">
            <label for="ns-award">Award Amount / Benefit *</label>
            <input id="ns-award" class="input" required placeholder="e.g. ₹50,000/year" />
          </div>
          <div class="field">
            <label for="ns-deadline">Cycle Note (optional)</label>
            <input id="ns-deadline" class="input" placeholder="e.g. Annual Cycle" />
          </div>
          <div class="field">
            <label for="ns-start-date">Starting Date to Apply</label>
            <input id="ns-start-date" class="input" type="text" placeholder="e.g. 1 Aug 2026" />
          </div>
          <div class="field">
            <label for="ns-end-date">Last Date to Apply</label>
            <input id="ns-end-date" class="input" type="text" placeholder="e.g. 30 Nov 2026" />
          </div>
          <div class="field span-2">
            <label for="ns-url">Official Application Website URL *</label>
            <input id="ns-url" class="input" type="url" required placeholder="https://example.org/scholarship" />
          </div>
          <div class="field">
            <label for="ns-income">Max Annual Income in INR (optional)</label>
            <input id="ns-income" class="input" type="number" min="0" placeholder="e.g. 500000" />
          </div>
          <div class="field">
            <label for="ns-pct">Min Percentage % (optional)</label>
            <input id="ns-pct" class="input" type="number" min="0" max="100" placeholder="e.g. 60" />
          </div>
          <div class="field span-2">
            <label for="ns-desc">Short Description &amp; Eligibility *</label>
            <textarea id="ns-desc" class="textarea" required placeholder="Describe who can apply, academic requirements, and benefits…"></textarea>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button>
          <button class="btn btn-primary" type="submit">Add to Database</button>
        </div>
      </form>
    `);

    const form = document.getElementById("add-scheme-form");
    form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await Api.createScholarship({
          title: document.getElementById("ns-title").value,
          provider: document.getElementById("ns-provider").value,
          type: document.getElementById("ns-type").value,
          country: document.getElementById("ns-country").value,
          states: document.getElementById("ns-state").value,
          award_amount: document.getElementById("ns-award").value,
          apply_start_date: document.getElementById("ns-start-date").value,
          apply_end_date: document.getElementById("ns-end-date").value,
          deadline_window: document.getElementById("ns-deadline").value || "",
          official_url: document.getElementById("ns-url").value,
          income_max_inr: document.getElementById("ns-income").value || null,
          min_percentage: document.getElementById("ns-pct").value || null,
          description: document.getElementById("ns-desc").value,
          levels: ["class_11_12", "diploma_iti", "ug", "pg"],
        });
        closeModal();
        showToast("Scholarship added and saved to database!");
        S.stats = await Api.getStats();
        if (S.route === "browse") await loadBrowse();
        if (S.route === "results") await runMatch(false);
        render();
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  function passwordStrength(pw) {
    let score = 0;
    if (pw.length >= 8) score += 1;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
    if (/\d/.test(pw)) score += 1;
    if (/[^A-Za-z0-9]/.test(pw)) score += 1;
    const labels = ["", "Weak", "Fair", "Good", "Strong"];
    const classes = ["", "weak", "fair", "good", "strong"];
    return { score, label: labels[score] || "Too short", cls: classes[score] || "" };
  }

  function updateCompareTray() {
    const tray = document.getElementById("compare-tray");
    if (!tray) return;
    if (!S.compareIds.length) {
      tray.hidden = true;
      tray.innerHTML = "";
      return;
    }
    tray.hidden = false;
    tray.innerHTML = `
      <span><strong>${S.compareIds.length}</strong> / 3 selected for comparison</span>
      <button type="button" class="btn btn-primary btn-sm" id="btn-open-compare">Compare Side-by-Side</button>
      <button type="button" class="btn btn-ghost btn-sm" id="btn-clear-compare" style="color:#cbd5e1;">Clear</button>
    `;
    document.getElementById("btn-open-compare")?.addEventListener("click", openCompareModal);
    document.getElementById("btn-clear-compare")?.addEventListener("click", () => {
      S.compareIds = [];
      updateCompareTray();
      render();
    });
  }

  function findScholarshipById(id) {
    return (
      S.matchData?.results?.find((x) => x.id === id) ||
      S.browseData?.find((x) => x.id === id) ||
      S.allQuickScholarships?.find((x) => x.id === id) ||
      null
    );
  }

  function openCompareModal() {
    const items = S.compareIds.map(findScholarshipById).filter(Boolean);
    if (!items.length) return;
    const rows = [
      ["Provider / Portal", (s) => `${s.provider} (${s.portal_name})`],
      ["Category", (s) => typeLabel(s.type)],
      ["Award / Benefit", (s) => s.award_amount],
      ["Starting Date", (s) => s.apply_start_date || "Check portal"],
      ["Official Last Date", (s) => s.apply_end_date || s.deadline_window],
      ["Status", (s) => s.deadline_status?.label || "Check Site"],
      ["Eligible Categories", (s) => (s.categories || []).join(", ")],
      ["Family Income Cap", (s) => (s.income_max_inr ? `≤ ₹${Number(s.income_max_inr).toLocaleString()}` : s.income_max_usd ? `≤ $${Number(s.income_max_usd).toLocaleString()}` : "No strict cap")],
      ["Minimum Marks", (s) => (s.min_percentage != null ? `${s.min_percentage}%` : "No fixed cutoff")],
      ["Documents Needed", (s) => `${(s.documents || []).length} documents`],
    ];
    openModal(`
      <div class="modal-header">
        <div>
          <span class="badge badge-central">Side-by-Side Comparison</span>
          <h2>Compare Scholarships (${items.length})</h2>
        </div>
        <button class="icon-btn" type="button" data-action="close-modal" aria-label="Close">✕</button>
      </div>
      <div class="table-scroll">
        <table class="review-table" style="min-width:560px;">
          <thead>
            <tr>
              <th>Attribute</th>
              ${items.map((s) => `<th style="background:var(--surface);color:var(--text);text-transform:none;font-size:0.86rem;">${esc(s.title)}</th>`).join("")}
            </tr>
          </thead>
          <tbody>
            ${rows.map(([label, fn]) => `
              <tr>
                <th>${esc(label)}</th>
                ${items.map((s) => `<td>${esc(fn(s))}</td>`).join("")}
              </tr>
            `).join("")}
            <tr>
              <th>Official Website</th>
              ${items.map((s) => `<td><a class="btn btn-primary btn-sm" href="${esc(safeUrl(s.official_url))}" target="_blank" rel="noopener noreferrer">Apply ↗</a></td>`).join("")}
            </tr>
          </tbody>
        </table>
      </div>
    `, "lg");
  }

  function openCommandPalette() {
    openModal(`
      <div class="cmd-input-wrap">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--text-soft);"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
        <input id="cmd-search-input" class="cmd-input" type="search" placeholder="Jump to scholarship, state portal, or page…" autofocus />
        <button class="btn btn-ghost btn-sm" type="button" data-action="close-modal">Esc</button>
      </div>
      <div class="cmd-results" id="cmd-results"></div>
    `, "cmd-panel");

    const input = document.getElementById("cmd-search-input");
    const box = document.getElementById("cmd-results");

    function renderCmd(q) {
      const term = (q || "").trim().toLowerCase();
      const pages = [
        { label: "Eligibility Assessment (5-Step NSP Form)", route: "home", tag: "Page" },
        { label: "Scholarship Directory (105+ Verified Schemes)", route: "browse", tag: "Page" },
        { label: "Official Deadline Timeline & Calendar (.ics)", route: "deadlines", tag: "Page" },
        { label: "Official Portals (36 States/UTs + Central)", route: "portals", tag: "Page" },
        { label: "Live Google & Web Scholarship Search", route: "discover", tag: "Page" },
        { label: "My Search History (Re-run Past Searches)", route: "history", tag: "Page" },
        { label: "Saved Bookmarks, Profiles & Doc Vault", route: "saved", tag: "Page" },
        { label: "Database & Active Users Analytics", route: "dashboard", tag: "Page" },
      ].filter((pg) => !term || pg.label.toLowerCase().includes(term));

      const matches = (S.allQuickScholarships || [])
        .filter((s) => !term || `${s.title} ${s.provider} ${s.portal_name} ${(s.states || []).join(" ")}`.toLowerCase().includes(term))
        .slice(0, term ? 10 : 5);

      box.innerHTML = `
        ${pages.length ? `<div class="cmd-group-label">Navigation</div>${pages.map((pg) => `
          <button type="button" class="cmd-item" data-cmd-route="${pg.route}">
            <span>${esc(pg.label)}</span>
            <span class="badge badge-web">${pg.tag}</span>
          </button>
        `).join("")}` : ""}
        ${matches.length ? `<div class="cmd-group-label">Scholarships</div>${matches.map((s) => `
          <button type="button" class="cmd-item" data-cmd-sch="${esc(s.id)}">
            <span><strong>${esc(s.title)}</strong> <small style="color:var(--text-muted);">· ${esc(s.apply_end_date)}</small></span>
            <span class="badge badge-${esc(s.type)}">${esc(typeLabel(s.type))}</span>
          </button>
        `).join("")}` : ""}
        ${!pages.length && !matches.length ? `<p style="padding:18px;text-align:center;color:var(--text-muted);font-size:0.86rem;">No matches for "${esc(q)}"</p>` : ""}
      `;

      box.querySelectorAll("[data-cmd-route]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const r = btn.getAttribute("data-cmd-route");
          closeModal();
          if (r === "browse" && !S.browseData.length) await loadBrowse();
          if (r === "portals" && !S.portalsData.length) await loadPortals();
          if (r === "dashboard") await loadAnalytics();
          if (r === "saved") await syncUserData();
          navigate(r);
        });
      });
      box.querySelectorAll("[data-cmd-sch]").forEach((btn) => {
        btn.addEventListener("click", () => {
          openScholarshipModal(btn.getAttribute("data-cmd-sch"));
        });
      });
    }

    renderCmd("");
    input?.focus();
    input?.addEventListener("input", (e) => renderCmd(e.target.value));
  }

  function openAuthModal(mode = "login", accountTab = "profile") {
    if (S.user) {
      const states = S.options?.countries?.India || [];
      openModal(`
        <div class="modal-header">
          <div>
            <span class="badge badge-eligible">Signed In · Active Session</span>
            <h2>Account &amp; Security Settings</h2>
            <p class="sch-provider" style="margin-top:3px;">${esc(S.user.email)} · Role: ${esc(S.user.role || "student")}</p>
          </div>
          <button class="icon-btn" type="button" data-action="close-modal">✕</button>
        </div>
        <div class="auth-tabs" style="max-width:340px;">
          <button type="button" class="auth-tab ${accountTab === "profile" ? "active" : ""}" id="acct-tab-prof">Profile Details</button>
          <button type="button" class="auth-tab ${accountTab === "security" ? "active" : ""}" id="acct-tab-sec">Change Password</button>
        </div>
        <div id="acct-msg"></div>
        ${accountTab === "profile" ? `
          <form id="acct-profile-form" class="form-stack">
            <div class="form-grid">
              <div class="field">
                <label for="ac-name">Full Name</label>
                <input id="ac-name" class="input" required value="${esc(S.user.name)}" />
              </div>
              <div class="field">
                <label for="ac-phone">Mobile Number <span class="field-hint">Optional</span></label>
                <input id="ac-phone" class="input" placeholder="+91 98765 43210" value="${esc(S.user.phone || "")}" />
              </div>
              <div class="field">
                <label for="ac-state">Preferred State / UT</label>
                <select id="ac-state" class="select">
                  <option value="">Select state</option>
                  ${states.map((st) => `<option value="${esc(st)}" ${S.user.preferred_state === st ? "selected" : ""}>${esc(st)}</option>`).join("")}
                </select>
              </div>
              <div class="field">
                <label for="ac-role">Account Type</label>
                <select id="ac-role" class="select">
                  ${["student", "parent", "counselor"].map((r) => `<option value="${r}" ${(S.user.role || "student") === r ? "selected" : ""}>${r.charAt(0).toUpperCase() + r.slice(1)}</option>`).join("")}
                </select>
              </div>
            </div>
            <div class="modal-footer">
              <button class="btn btn-danger btn-sm" type="button" id="btn-logout">Sign Out</button>
              <button class="btn btn-primary" type="submit">Save Changes</button>
            </div>
          </form>
        ` : `
          <form id="acct-pw-form" class="form-stack">
            <div class="field">
              <label for="cp-curr">Current Password</label>
              <div class="pw-wrap">
                <input id="cp-curr" class="input" type="password" required autocomplete="current-password" />
                <button type="button" class="pw-toggle" data-toggle-pw="cp-curr">Show</button>
              </div>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="cp-new">New Password</label>
                <div class="pw-wrap">
                  <input id="cp-new" class="input" type="password" required minlength="8" autocomplete="new-password" />
                  <button type="button" class="pw-toggle" data-toggle-pw="cp-new">Show</button>
                </div>
              </div>
              <div class="field">
                <label for="cp-conf">Confirm New Password</label>
                <div class="pw-wrap">
                  <input id="cp-conf" class="input" type="password" required minlength="8" autocomplete="new-password" />
                  <button type="button" class="pw-toggle" data-toggle-pw="cp-conf">Show</button>
                </div>
              </div>
            </div>
            <p style="font-size:0.78rem;color:var(--text-muted);margin:0;">Minimum 8 characters with both letters and at least one number. Stored with salted <code>scrypt</code> hashing.</p>
            <div class="modal-footer">
              <button class="btn btn-danger btn-sm" type="button" id="btn-logout">Sign Out</button>
              <button class="btn btn-primary" type="submit">Update Password</button>
            </div>
          </form>
        `}
      `);

      document.getElementById("acct-tab-prof")?.addEventListener("click", () => openAuthModal("login", "profile"));
      document.getElementById("acct-tab-sec")?.addEventListener("click", () => openAuthModal("login", "security"));
      document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const inp = document.getElementById(btn.getAttribute("data-toggle-pw"));
          if (!inp) return;
          inp.type = inp.type === "password" ? "text" : "password";
          btn.textContent = inp.type === "password" ? "Show" : "Hide";
        });
      });
      document.getElementById("btn-logout")?.addEventListener("click", async () => {
        try { await Api.logout(); } catch { /* ignore */ }
        Api.setToken("");
        S.user = null;
        await syncUserData();
        closeModal();
        updateNav();
        showToast("Signed out safely.");
        render();
      });
      document.getElementById("acct-profile-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const msgBox = document.getElementById("acct-msg");
        try {
          const res = await Api.updateAccount({
            name: document.getElementById("ac-name").value,
            phone: document.getElementById("ac-phone").value,
            preferred_state: document.getElementById("ac-state").value,
            role: document.getElementById("ac-role").value,
          });
          S.user = res.user;
          updateNav();
          msgBox.innerHTML = `<div class="alert-success">Account profile updated successfully.</div>`;
        } catch (err) {
          msgBox.innerHTML = `<div class="alert-error">${esc(err.message)}</div>`;
        }
      });
      document.getElementById("acct-pw-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const msgBox = document.getElementById("acct-msg");
        try {
          await Api.changePassword({
            current_password: document.getElementById("cp-curr").value,
            new_password: document.getElementById("cp-new").value,
            confirm_password: document.getElementById("cp-conf").value,
          });
          msgBox.innerHTML = `<div class="alert-success">Password changed successfully.</div>`;
          e.target.reset();
        } catch (err) {
          msgBox.innerHTML = `<div class="alert-error">${esc(err.message)}</div>`;
        }
      });
      return;
    }

    const isLogin = mode === "login";
    const states = S.options?.countries?.India || [];
    openModal(`
      <div class="auth-split">
        <aside class="auth-aside">
          <div>
            <div style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:1rem;">
              <img src="assets/favicon.svg" alt="" width="28" height="28" />
              <span>ScholarshipFinder</span>
            </div>
            <h3>One account for every scholarship portal.</h3>
            <p>Optional — you can check eligibility without signing in. Create an account to sync saved schemes and student profiles.</p>
            <ul class="auth-perks">
              <li><span>✓</span> Save multiple student profiles (10th, 12th, UG/PG)</li>
              <li><span>✓</span> Sync bookmarks &amp; document checklists</li>
              <li><span>✓</span> Track 2026–27 official last dates</li>
              <li><span>✓</span> Salted <code>scrypt</code> password security</li>
            </ul>
          </div>
          <p style="font-size:0.74rem;color:#64748b;margin:16px 0 0;">Zero spam · Official government links only · Free forever</p>
        </aside>

        <div class="auth-main">
          <div class="modal-header" style="margin-bottom:6px;">
            <div>
              <h2>${isLogin ? "Welcome back" : "Create your account"}</h2>
              <p class="sch-provider">${isLogin ? "Sign in to access your saved profiles & bookmarks." : "Register in 30 seconds to save your progress."}</p>
            </div>
            <button class="icon-btn" type="button" data-action="close-modal" aria-label="Close">✕</button>
          </div>

          <div class="auth-tabs">
            <button type="button" class="auth-tab ${isLogin ? "active" : ""}" id="tab-auth-login">Sign In</button>
            <button type="button" class="auth-tab ${!isLogin ? "active" : ""}" id="tab-auth-reg">Create Account</button>
          </div>

          <div id="auth-error-box"></div>

          <form id="auth-form" class="form-stack" novalidate>
            ${isLogin ? "" : `
              <div class="form-grid">
                <div class="field">
                  <label for="auth-name">Full Name *</label>
                  <input id="auth-name" class="input" type="text" required placeholder="e.g. Aarav Sharma" autocomplete="name" />
                </div>
                <div class="field">
                  <label for="auth-role">I am a</label>
                  <select id="auth-role" class="select">
                    <option value="student">Student</option>
                    <option value="parent">Parent / Guardian</option>
                    <option value="counselor">Teacher / Counselor</option>
                  </select>
                </div>
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="auth-phone">Mobile Number <span class="field-hint">Optional</span></label>
                  <input id="auth-phone" class="input" type="tel" placeholder="+91 98765 43210" autocomplete="tel" />
                </div>
                <div class="field">
                  <label for="auth-state">State / UT <span class="field-hint">Optional</span></label>
                  <select id="auth-state" class="select">
                    <option value="">Select state</option>
                    ${states.map((st) => `<option value="${esc(st)}">${esc(st)}</option>`).join("")}
                  </select>
                </div>
              </div>
            `}

            <div class="field">
              <label for="auth-email">Email Address *</label>
              <input id="auth-email" class="input" type="email" required placeholder="name@example.com" autocomplete="email" />
            </div>

            <div class="field">
              <label for="auth-pass">Password *</label>
              <div class="pw-wrap">
                <input id="auth-pass" class="input" type="password" required placeholder="${isLogin ? "Enter your password" : "Min 8 chars (letters + number)"}" autocomplete="${isLogin ? "current-password" : "new-password"}" />
                <button type="button" class="pw-toggle" data-toggle-pw="auth-pass">Show</button>
              </div>
              ${isLogin ? "" : `
                <div class="pw-strength" id="pw-strength-meter">
                  <div class="pw-bars"><span class="pw-bar"></span><span class="pw-bar"></span><span class="pw-bar"></span><span class="pw-bar"></span></div>
                  <span id="pw-strength-label" style="color:var(--text-soft);">Strength</span>
                </div>
              `}
            </div>

            ${isLogin ? `
              <div style="display:flex;align-items:center;justify-content:space-between;font-size:0.82rem;">
                <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;color:var(--text-secondary);">
                  <input type="checkbox" id="auth-remember" checked style="accent-color:var(--primary);" />
                  Keep me signed in (30 days)
                </label>
                <button type="button" class="btn btn-ghost btn-sm" id="btn-forgot-pw" style="height:26px;padding:0 6px;color:var(--primary);">Forgot password?</button>
              </div>
            ` : `
              <div class="field">
                <label for="auth-confirm">Confirm Password *</label>
                <div class="pw-wrap">
                  <input id="auth-confirm" class="input" type="password" required placeholder="Re-enter your password" autocomplete="new-password" />
                  <button type="button" class="pw-toggle" data-toggle-pw="auth-confirm">Show</button>
                </div>
              </div>
              <label style="display:flex;align-items:flex-start;gap:7px;font-size:0.79rem;color:var(--text-muted);cursor:pointer;">
                <input type="checkbox" id="auth-terms" required style="accent-color:var(--primary);margin-top:2px;" />
                <span>I understand ScholarshipFinder links to official portals and does not charge fees or collect official application money.</span>
              </label>
            `}

            <button class="btn btn-primary btn-lg" type="submit" style="width:100%;" id="auth-submit-btn">
              ${isLogin ? "Sign In to Account" : "Create Free Account"}
            </button>
          </form>
        </div>
      </div>
    `, "auth-panel");

    document.getElementById("tab-auth-login")?.addEventListener("click", () => openAuthModal("login"));
    document.getElementById("tab-auth-reg")?.addEventListener("click", () => openAuthModal("register"));
    document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inp = document.getElementById(btn.getAttribute("data-toggle-pw"));
        if (!inp) return;
        inp.type = inp.type === "password" ? "text" : "password";
        btn.textContent = inp.type === "password" ? "Show" : "Hide";
      });
    });
    document.getElementById("btn-forgot-pw")?.addEventListener("click", () => {
      document.getElementById("auth-error-box").innerHTML =
        `<div class="alert-success">Self-hosted mode: password recovery via email requires SMTP setup in production. For local resets, contact the site admin or create a new account with a different email.</div>`;
    });
    if (!isLogin) {
      document.getElementById("auth-pass")?.addEventListener("input", (e) => {
        const st = passwordStrength(e.target.value);
        const bars = document.querySelectorAll("#pw-strength-meter .pw-bar");
        bars.forEach((b, i) => {
          b.className = "pw-bar" + (i < st.score ? " " + st.cls : "");
        });
        const lbl = document.getElementById("pw-strength-label");
        if (lbl) lbl.textContent = e.target.value ? st.label : "Strength";
      });
    }
    document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("auth-error-box");
      const btn = document.getElementById("auth-submit-btn");
      errBox.innerHTML = "";
      const email = document.getElementById("auth-email").value.trim();
      const password = document.getElementById("auth-pass").value;

      if (!isLogin && !document.getElementById("auth-terms")?.checked) {
        errBox.innerHTML = `<div class="alert-error">Please accept the portal terms checkbox to continue.</div>`;
        return;
      }
      if (!isLogin && document.getElementById("auth-confirm")?.value !== password) {
        errBox.innerHTML = `<div class="alert-error">Passwords do not match. Please check and try again.</div>`;
        return;
      }
      try {
        btn.disabled = true;
        btn.textContent = isLogin ? "Signing in…" : "Creating account…";
        const res = isLogin
          ? await Api.login({ email, password, remember: Boolean(document.getElementById("auth-remember")?.checked) })
          : await Api.register({
              name: document.getElementById("auth-name").value,
              email,
              password,
              confirm_password: document.getElementById("auth-confirm").value,
              phone: document.getElementById("auth-phone").value,
              preferred_state: document.getElementById("auth-state").value,
              role: document.getElementById("auth-role").value,
              remember: true,
            });
        Api.setToken(res.token);
        S.user = res.user;
        await syncUserData();
        closeModal();
        updateNav();
        showToast(`Welcome, ${res.user.name}!`);
        render();
      } catch (err) {
        errBox.innerHTML = `<div class="alert-error">${esc(err.message)}</div>`;
        btn.disabled = false;
        btn.textContent = isLogin ? "Sign In to Account" : "Create Free Account";
      }
    });
  }

  function promptSaveProfile() {
    openModal(`
      <div class="modal-header">
        <div><h2>Save Student Profile</h2></div>
        <button class="icon-btn" type="button" data-action="close-modal">✕</button>
      </div>
      <form id="save-prof-form">
        <div class="field">
          <label for="sp-label">Profile Name</label>
          <input id="sp-label" class="input" required placeholder="e.g. My BTech Profile (Maharashtra)" value="${esc(S.profile.state !== "All" ? S.profile.state + " " + S.profile.category : S.profile.country)}" />
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button>
          <button class="btn btn-primary" type="submit">Save Profile</button>
        </div>
      </form>
    `, "sm");
    document.getElementById("save-prof-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const label = document.getElementById("sp-label").value.trim();
        await Api.saveProfile(label, S.profile);
        await syncUserData();
        closeModal();
        showToast(`Saved profile "${label}"!`);
        if (S.route === "home" || S.route === "saved") render();
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  // ---------- Data Loaders ----------
  async function syncUserData() {
    const [bRes, pRes, hRes] = await Promise.all([
      Api.getBookmarks().catch(() => ({ bookmarks: [] })),
      Api.getProfiles().catch(() => ({ profiles: [] })),
      Api.getHistory().catch(() => ({ match_history: [], web_history: [], total: 0 })),
    ]);
    S.bookmarks = bRes.bookmarks || [];
    S.savedProfiles = pRes.profiles || [];
    S.historyData = hRes;
    updateNav();
  }

  async function loadHistory() {
    try {
      S.historyData = await Api.getHistory();
    } catch { /* ignore */ }
  }

  function collectFormProfile() {
    const p = { ...S.profile };
    const setIf = (id, key) => {
      const el = document.getElementById(id);
      if (el) p[key] = el.value;
    };
    // Step 1
    setIf("f-name", "full_name");
    const ddEl = document.getElementById("f-dob-day");
    const mmEl = document.getElementById("f-dob-month");
    const yyEl = document.getElementById("f-dob-year");
    if (ddEl && mmEl && yyEl) {
      if (ddEl.value && mmEl.value && yyEl.value) {
        p.dob = `${yyEl.value}-${mmEl.value}-${ddEl.value}`;
      } else {
        p.dob = "";
      }
    }
    setIf("f-country", "country");
    setIf("f-state", "state");
    setIf("f-district", "district");
    // Step 2
    setIf("f-level", "level");
    setIf("f-stream", "stream");
    setIf("f-inst", "institution_type");
    setIf("f-inst-state", "institution_state");
    setIf("f-year", "study_year");
    // Step 3
    setIf("f-board10", "board_10");
    setIf("f-year10", "pass_year_10");
    setIf("f-pct10", "pct_10");
    setIf("f-board12", "board_12");
    setIf("f-year12", "pass_year_12");
    setIf("f-pct12", "pct_12");
    setIf("f-pct", "percentage");
    setIf("f-exam", "exam_qualified");
    // Step 4
    setIf("f-category", "category");
    setIf("f-minority", "minority_group");
    setIf("f-gender", "gender");
    setIf("f-currency", "currency");
    setIf("f-income", "annual_income");
    setIf("f-occupation", "parent_occupation");
    setIf("f-gedu", "guardian_education");
    const otrEl = document.getElementById("f-otr");
    if (otrEl) p.has_aadhaar_otr = Boolean(otrEl.checked);
    const dbtEl = document.getElementById("f-dbt");
    if (dbtEl) p.has_dbt_bank = Boolean(dbtEl.checked);
    const certEl = document.getElementById("f-cert");
    if (certEl) p.has_income_caste_cert = Boolean(certEl.checked);
    // Step 5 (only overwrite checkboxes if rendered in current step)
    if (document.querySelector(".tag-checkbox")) {
      p.special_tags = Array.from(document.querySelectorAll(".tag-checkbox:checked")).map((cb) => cb.value);
    }
    setIf("f-keyword", "keyword");
    const incNot = document.getElementById("f-include-not");
    if (incNot) p.include_not_eligible = Boolean(incNot.checked);

    S.profile = p;
    S.persistProfile(p);
    return p;
  }

  async function loadAnalytics() {
    try {
      S.analyticsData = await Api.getAnalytics();
      S.stats = await Api.getStats();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function runMatch(goToResults = true) {
    try {
      const btn = document.getElementById("btn-find-submit");
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Matching…";
      }
      S.matchData = await Api.match(S.profile);
      S.matchFilter = { tab: "all", status: "all", deadline: "all", search: "", sort: "score" };
      S.setProfileCompleted(true);
      S.editingProfile = false;
      // Save initial student profile record silently when completing onboarding
      if (S.savedProfiles.length === 0) {
        const autoLabel = S.profile.full_name
          ? `${S.profile.full_name} (${S.profile.state})`
          : `${S.profile.state !== "All" ? S.profile.state : S.profile.country} ${S.profile.category}`;
        Api.saveProfile(autoLabel, S.profile).then(() => syncUserData()).catch(() => {});
      }
      await loadHistory();
      if (goToResults) navigate("results");
    } catch (err) {
      showToast(err.message);
      const btn = document.getElementById("btn-find-submit");
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Find Eligible Scholarships →";
      }
    }
  }

  async function runDiscover(customQuery = "", sourceOverride = null) {
    if (sourceOverride != null) S.discoverSource = sourceOverride;
    S.discoverLoading = true;
    S.discoverQuery = customQuery;
    render();
    try {
      S.discoverData = await Api.discover(S.profile, customQuery, 10, S.discoverSource || "all");
      await loadHistory();
    } catch (err) {
      showToast(err.message);
    } finally {
      S.discoverLoading = false;
      render();
    }
  }

  async function loadBrowse() {
    const bf = S.browseFilter;
    const res = await Api.getScholarships({
      type: bf.type === "all" ? "" : bf.type,
      country: bf.country === "All" ? "" : bf.country,
      level: bf.level === "All" ? "" : bf.level,
      q: bf.q,
    });
    S.browseData = res.scholarships || [];
  }

  async function loadPortals() {
    const pf = S.portalFilter;
    const res = await Api.getPortals({
      type: pf.type === "all" ? "" : pf.type,
      q: pf.q,
    });
    S.portalsData = res.portals || [];
  }

  // ---------- Export Helpers ----------
  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function exportBookmarksCSV() {
    const header = ["Title", "Provider", "Type", "Award", "Typical Window", "URL"];
    const escapeCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = S.bookmarks.map((b) =>
      [b.title, b.provider, b.type, b.award_amount, b.deadline_window, b.url].map(escapeCsv).join(",")
    );
    downloadFile([header.join(","), ...rows].join("\n"), "saved-scholarships.csv", "text/csv;charset=utf-8");
    showToast("Exported saved-scholarships.csv");
  }

  function exportBookmarksJSON() {
    downloadFile(JSON.stringify(S.bookmarks, null, 2), "saved-scholarships.json", "application/json");
    showToast("Exported saved-scholarships.json");
  }

  // ---------- View-Specific Event Binding ----------
  function bindViewEvents() {
    // Home 5-Step Wizard events
    const form = document.getElementById("match-form");
    if (form) {
      document.getElementById("f-country")?.addEventListener("change", (e) => {
        collectFormProfile();
        S.profile.country = e.target.value;
        S.profile.state = e.target.value === "India" ? "Maharashtra" : "All";
        S.profile.currency = e.target.value === "India" ? "INR" : e.target.value === "United Kingdom" ? "GBP" : e.target.value === "Canada" ? "CAD" : e.target.value === "Australia" ? "AUD" : e.target.value === "Germany" ? "EUR" : "USD";
        S.persistProfile(S.profile);
        render();
      });
      document.querySelectorAll("[data-residence]").forEach((btn) => {
        btn.addEventListener("click", () => {
          collectFormProfile();
          S.profile.residence_area = btn.getAttribute("data-residence");
          S.persistProfile(S.profile);
          render();
        });
      });
      document.querySelectorAll("[data-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
          collectFormProfile();
          S.profile.mode_of_study = btn.getAttribute("data-mode");
          S.persistProfile(S.profile);
          render();
        });
      });
      document.querySelectorAll("[data-hostel]").forEach((btn) => {
        btn.addEventListener("click", () => {
          collectFormProfile();
          S.profile.hosteler_status = btn.getAttribute("data-hostel");
          S.persistProfile(S.profile);
          render();
        });
      });
      document.querySelectorAll("[data-active-sch]").forEach((btn) => {
        btn.addEventListener("click", () => {
          collectFormProfile();
          S.profile.has_active_scholarship = btn.getAttribute("data-active-sch");
          S.persistProfile(S.profile);
          render();
        });
      });
      // Fixed zero-focus-loss DOB handler (never calls full render()!)
      function updateDobInPlace() {
        const dd = document.getElementById("f-dob-day")?.value || "";
        const mm = document.getElementById("f-dob-month")?.value || "";
        const yy = document.getElementById("f-dob-year")?.value || "";
        const errEl = document.getElementById("dob-error");
        const chipEl = document.getElementById("dob-age-chip");
        if (!dd || !mm || !yy) {
          S.profile.dob = "";
          if (errEl) { errEl.hidden = true; errEl.textContent = ""; }
          if (chipEl) { chipEl.className = "field-hint"; chipEl.textContent = "Checks age limits"; }
          S.persistProfile(S.profile);
          return;
        }
        const yN = Number(yy), mN = Number(mm), dN = Number(dd);
        const testDt = new Date(yN, mN - 1, dN);
        const valid =
          testDt.getFullYear() === yN &&
          testDt.getMonth() === mN - 1 &&
          testDt.getDate() === dN &&
          testDt <= new Date();
        if (!valid) {
          if (errEl) { errEl.hidden = false; errEl.textContent = "Please choose a valid calendar date."; }
          if (chipEl) { chipEl.className = "field-hint"; chipEl.textContent = "Invalid date"; }
          return;
        }
        if (errEl) { errEl.hidden = true; errEl.textContent = ""; }
        S.profile.dob = `${yy}-${mm}-${dd}`;
        S.persistProfile(S.profile);
        const a = calcAge(S.profile.dob);
        if (chipEl) {
          chipEl.className = a ? "age-chip" : "field-hint";
          chipEl.textContent = a ? `Age: ${a} yrs` : "Checks age limits";
        }
      }
      ["f-dob-day", "f-dob-month", "f-dob-year"].forEach((id) => {
        document.getElementById(id)?.addEventListener("change", updateDobInPlace);
      });
      document.querySelectorAll("#f-otr, #f-dbt, #f-cert").forEach((cb) => {
        cb.addEventListener("change", () => {
          collectFormProfile();
          cb.closest(".check-pill")?.classList.toggle("checked", cb.checked);
        });
      });
      document.getElementById("f-category")?.addEventListener("change", (e) => {
        const mw = document.getElementById("minority-wrap");
        if (mw) mw.hidden = e.target.value !== "Minority";
      });
      document.getElementById("f-currency")?.addEventListener("change", (e) => {
        collectFormProfile();
        S.profile.currency = e.target.value;
        S.persistProfile(S.profile);
        render();
      });
      document.querySelectorAll("[data-scope]").forEach((btn) => {
        btn.addEventListener("click", () => {
          collectFormProfile();
          S.profile.study_scope = btn.getAttribute("data-scope");
          S.persistProfile(S.profile);
          render();
        });
      });
      document.querySelectorAll("[data-income-preset]").forEach((chip) => {
        chip.addEventListener("click", () => {
          const inp = document.getElementById("f-income");
          if (inp) inp.value = chip.getAttribute("data-income-preset");
          document.querySelectorAll("[data-income-preset]").forEach((c) => c.classList.remove("active"));
          chip.classList.add("active");
        });
      });
      document.querySelectorAll(".tag-checkbox, #f-include-not").forEach((cb) => {
        cb.addEventListener("change", () => {
          cb.closest(".check-pill")?.classList.toggle("checked", cb.checked);
        });
      });
      document.querySelectorAll("[data-goto-step]").forEach((pill) => {
        pill.addEventListener("click", () => {
          collectFormProfile();
          S.wizardStep = Number(pill.getAttribute("data-goto-step"));
          render();
        });
      });
      document.getElementById("btn-step-next")?.addEventListener("click", () => {
        collectFormProfile();
        if (S.wizardStep < 5) {
          S.wizardStep += 1;
          render();
          window.scrollTo({ top: 180, behavior: "smooth" });
        }
      });
      document.getElementById("btn-step-back")?.addEventListener("click", () => {
        collectFormProfile();
        if (S.wizardStep > 1) {
          S.wizardStep -= 1;
          render();
          window.scrollTo({ top: 180, behavior: "smooth" });
        }
      });
      document.getElementById("btn-reset-form")?.addEventListener("click", () => {
        S.profile = { ...S.DEFAULT_PROFILE, annual_income: "", pct_10: "", pct_12: "", percentage: "", special_tags: [] };
        S.wizardStep = 1;
        S.persistProfile(S.profile);
        render();
        showToast("Form cleared.");
      });
      document.getElementById("btn-save-profile")?.addEventListener("click", () => {
        collectFormProfile();
        promptSaveProfile();
      });
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        collectFormProfile();
        if (S.wizardStep < 5) {
          S.wizardStep += 1;
          render();
          return;
        }
        await runMatch(true);
      });
    }

    // Buddy4Study Home Portal & Source Filter events
    document.getElementById("btn-edit-profile")?.addEventListener("click", () => {
      S.editingProfile = true;
      S.wizardStep = 1;
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    document.getElementById("btn-cancel-edit")?.addEventListener("click", () => {
      S.editingProfile = false;
      render();
    });
    document.getElementById("btn-open-results")?.addEventListener("click", () => navigate("results"));
    document.getElementById("b4s-home-search")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = document.getElementById("b4s-search-input")?.value.trim() || "";
      S.browseFilter = { type: "all", country: "All", level: "All", q };
      await loadBrowse();
      navigate("browse");
    });
    document.querySelectorAll("[data-b4s-quick]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const val = btn.getAttribute("data-b4s-quick");
        if (["class_9_10", "class_11_12", "ug", "pg"].includes(val)) {
          S.browseFilter = { type: "all", country: "All", level: val, q: "" };
        } else if (["private", "international"].includes(val)) {
          S.browseFilter = { type: val, country: "All", level: "All", q: "" };
        } else {
          S.browseFilter = { type: "all", country: "All", level: "All", q: val };
        }
        await loadBrowse();
        navigate("browse");
      });
    });
    document.querySelectorAll("[data-cat-jump]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [k, v] = (btn.getAttribute("data-cat-jump") || "").split(":");
        S.browseFilter = { type: k === "type" ? v : "all", country: "All", level: k === "level" ? v : "All", q: k === "q" ? v : "" };
        await loadBrowse();
        navigate("browse");
      });
    });
    document.querySelectorAll("[data-state-jump]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        S.browseFilter = { type: "all", country: "India", level: "All", q: btn.getAttribute("data-state-jump") };
        await loadBrowse();
        navigate("browse");
      });
    });
    document.querySelectorAll("[data-disc-source]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const q = document.getElementById("discover-input")?.value.trim() || S.discoverQuery || "";
        runDiscover(q, btn.getAttribute("data-disc-source"));
      });
    });

    // Hero scroll CTA, Share summary, History, Doc Vault events
    document.getElementById("btn-scroll-wizard")?.addEventListener("click", () => {
      document.getElementById("match-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    document.getElementById("btn-share-summary")?.addEventListener("click", async () => {
      if (!S.matchData) return;
      const top = S.matchData.results.slice(0, 5).map((s) => `- ${s.title} (${s.apply_end_date}) — ${s.official_url}`).join("\n");
      const text = `Scholarship Finder Match Summary (${S.matchData.counts.eligible} eligible of ${S.matchData.counts.total}):\n${top}`;
      try { await navigator.clipboard.writeText(text); showToast("Match summary copied!"); } catch { showToast("Could not copy summary."); }
    });
    document.querySelectorAll("[data-hist-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        S.historyTab = btn.getAttribute("data-hist-tab");
        render();
      });
    });
    document.getElementById("btn-refresh-history")?.addEventListener("click", async () => {
      await loadHistory();
      render();
      showToast("Search history refreshed.");
    });
    document.getElementById("btn-clear-history")?.addEventListener("click", async () => {
      await Api.clearHistory();
      await loadHistory();
      render();
      showToast("Search history cleared.");
    });
    document.querySelectorAll("[data-delete-history]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await Api.deleteHistoryItem(btn.getAttribute("data-delete-history"), btn.getAttribute("data-kind") || "match");
        await loadHistory();
        render();
        showToast("History entry removed.");
      });
    });
    document.querySelectorAll("[data-rerun-history]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const hid = Number(btn.getAttribute("data-rerun-history"));
        const entry = (S.historyData?.match_history || []).find((x) => x.id === hid);
        if (!entry) return;
        S.profile = { ...S.DEFAULT_PROFILE, ...(entry.profile || {}) };
        S.persistProfile(S.profile);
        await runMatch(true);
        showToast("Re-ran saved search!");
      });
    });
    document.querySelectorAll("[data-rerun-web]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const q = btn.getAttribute("data-rerun-web") || "";
        navigate("discover");
        await runDiscover(q);
      });
    });
    document.querySelectorAll(".vault-chk").forEach((cb) => {
      cb.addEventListener("change", () => {
        const k = cb.getAttribute("data-vault-key");
        S.docVault[k] = cb.checked;
        try { localStorage.setItem("sf_doc_vault", JSON.stringify(S.docVault)); } catch { /* ignore */ }
        render();
      });
    });

    // Dashboard events
    document.getElementById("btn-refresh-analytics")?.addEventListener("click", async () => {
      await loadAnalytics();
      render();
      showToast("Live database stats refreshed.");
    });
    document.getElementById("btn-export-analytics")?.addEventListener("click", () => {
      if (!S.analyticsData) return;
      downloadFile(JSON.stringify(S.analyticsData, null, 2), "scholarship-finder-database-stats.json", "application/json");
      showToast("Exported scholarship-finder-database-stats.json");
    });

    // Results events
    document.querySelectorAll("[data-result-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        S.matchFilter.tab = btn.getAttribute("data-result-tab");
        render();
      });
    });
    document.querySelectorAll("[data-kpi]").forEach((card) => {
      card.addEventListener("click", () => {
        const k = card.getAttribute("data-kpi");
        if (k === "eligible") {
          S.matchFilter.tab = "all";
          S.matchFilter.status = "eligible";
        } else {
          S.matchFilter.tab = k;
          S.matchFilter.status = "all";
        }
        render();
      });
    });
    document.getElementById("res-search")?.addEventListener("input", (e) => {
      S.matchFilter.search = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const next = document.getElementById("res-search");
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
    document.getElementById("res-status")?.addEventListener("change", (e) => {
      S.matchFilter.status = e.target.value;
      render();
    });
    document.getElementById("res-deadline")?.addEventListener("change", (e) => {
      S.matchFilter.deadline = e.target.value;
      render();
    });
    document.getElementById("res-sort")?.addEventListener("change", (e) => {
      S.matchFilter.sort = e.target.value;
      render();
    });
    document.querySelectorAll("[data-res-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        S.resultsView = btn.getAttribute("data-res-view");
        render();
      });
    });
    document.querySelectorAll("[data-browse-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        S.browseView = btn.getAttribute("data-browse-view");
        render();
      });
    });
    document.getElementById("btn-clear-res-filters")?.addEventListener("click", () => {
      S.matchFilter = { tab: "all", status: "all", deadline: "all", search: "", sort: "score" };
      render();
    });
    document.getElementById("btn-switch-web")?.addEventListener("click", () => {
      S.matchFilter.tab = "web";
      render();
      if (!S.discoverData) runDiscover("");
    });
    document.getElementById("btn-jump-web")?.addEventListener("click", () => {
      S.matchFilter.tab = "web";
      render();
      if (!S.discoverData) runDiscover("");
    });
    document.getElementById("btn-run-live-discover")?.addEventListener("click", () => runDiscover(""));
    document.getElementById("btn-print-results")?.addEventListener("click", () => window.print());
    document.getElementById("btn-save-profile-results")?.addEventListener("click", promptSaveProfile);

    // Browse events
    document.querySelectorAll("[data-browse-type]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        S.browseFilter.type = btn.getAttribute("data-browse-type");
        await loadBrowse();
        render();
      });
    });
    let browseTimer;
    document.getElementById("browse-q")?.addEventListener("input", (e) => {
      S.browseFilter.q = e.target.value;
      clearTimeout(browseTimer);
      browseTimer = setTimeout(async () => {
        await loadBrowse();
        const pos = document.getElementById("browse-q")?.selectionStart || 0;
        render();
        const next = document.getElementById("browse-q");
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      }, 220);
    });
    document.getElementById("browse-country")?.addEventListener("change", async (e) => {
      S.browseFilter.country = e.target.value;
      await loadBrowse();
      render();
    });
    document.getElementById("browse-level")?.addEventListener("change", async (e) => {
      S.browseFilter.level = e.target.value;
      await loadBrowse();
      render();
    });
    document.getElementById("btn-browse-reset")?.addEventListener("click", async () => {
      S.browseFilter = { type: "all", country: "All", level: "All", q: "" };
      await loadBrowse();
      render();
    });
    document.getElementById("btn-browse-add")?.addEventListener("click", openAddSchemeModal);

    // Portals events
    document.querySelectorAll("[data-portal-type]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        S.portalFilter.type = btn.getAttribute("data-portal-type");
        await loadPortals();
        render();
      });
    });
    let portalTimer;
    document.getElementById("portal-q")?.addEventListener("input", (e) => {
      S.portalFilter.q = e.target.value;
      clearTimeout(portalTimer);
      portalTimer = setTimeout(async () => {
        await loadPortals();
        const pos = document.getElementById("portal-q")?.selectionStart || 0;
        render();
        const next = document.getElementById("portal-q");
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      }, 200);
    });

    // Discover view events
    document.getElementById("discover-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = document.getElementById("discover-input")?.value.trim() || "";
      runDiscover(q);
    });
    document.getElementById("btn-discover-profile")?.addEventListener("click", () => {
      runDiscover("");
    });

    // Saved view events
    document.getElementById("btn-export-csv")?.addEventListener("click", exportBookmarksCSV);
    document.getElementById("btn-export-json")?.addEventListener("click", exportBookmarksJSON);
    document.querySelectorAll("[data-remove-bookmark]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await Api.removeBookmark(btn.getAttribute("data-remove-bookmark"));
        await syncUserData();
        showToast("Removed from saved.");
        render();
      });
    });
    document.querySelectorAll("[data-load-profile]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const pid = Number(btn.getAttribute("data-load-profile"));
        const sp = S.savedProfiles.find((x) => x.id === pid);
        if (!sp) return;
        S.profile = { ...S.DEFAULT_PROFILE, ...sp.profile };
        S.persistProfile(S.profile);
        await runMatch(true);
        showToast(`Loaded "${sp.label}"`);
      });
    });
    document.querySelectorAll("[data-delete-profile]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await Api.deleteProfile(btn.getAttribute("data-delete-profile"));
        await syncUserData();
        showToast("Profile deleted.");
        render();
      });
    });
  }

  // ---------- Global Delegated Clicks ----------
  function bindGlobalEvents() {
    document.addEventListener("click", async (e) => {
      const navTarget = e.target.closest("[data-nav]");
      if (navTarget && !navTarget.matches("a[target='_blank']")) {
        e.preventDefault();
        const route = navTarget.getAttribute("data-nav");
        if (route === "browse" && !S.browseData.length) await loadBrowse();
        if (route === "portals" && !S.portalsData.length) await loadPortals();
        if (route === "discover" && !S.discoverData) {
          // Load instant Google packs via match if not yet loaded
          try {
            if (!S.matchData) S.matchData = await Api.match(S.profile);
          } catch { /* ignore */ }
        }
        if (route === "saved") await syncUserData();
        if (route === "history") await loadHistory();
        if (route === "dashboard") await loadAnalytics();
        navigate(route);
        return;
      }

      const actionEl = e.target.closest("[data-action]");
      if (!actionEl) return;
      const action = actionEl.getAttribute("data-action");

      if (action === "close-modal") {
        closeModal();
      } else if (action === "view-details") {
        openScholarshipModal(actionEl.getAttribute("data-sch-id"));
      } else if (action === "download-ics") {
        const sObj = findScholarshipById(actionEl.getAttribute("data-sch-id"));
        if (sObj) downloadICS(sObj);
      } else if (action === "toggle-compare") {
        const sid = actionEl.getAttribute("data-sch-id");
        if (S.compareIds.includes(sid)) {
          S.compareIds = S.compareIds.filter((id) => id !== sid);
        } else if (S.compareIds.length >= 3) {
          actionEl.checked = false;
          showToast("You can compare up to 3 scholarships at a time.");
          return;
        } else {
          S.compareIds = [...S.compareIds, sid];
        }
        updateCompareTray();
      } else if (action === "sync-dates") {
        const sid = actionEl.getAttribute("data-sch-id");
        actionEl.disabled = true;
        actionEl.textContent = "Checking…";
        try {
          const res = await Api.syncDates(sid);
          showToast(res.message || "Checked official website.");
          if (res.scholarship && S.matchData?.results) {
            const idx = S.matchData.results.findIndex((x) => x.id === sid);
            if (idx >= 0) S.matchData.results[idx] = { ...S.matchData.results[idx], ...res.scholarship };
          }
          if (res.scholarship && S.browseData?.length) {
            const idx = S.browseData.findIndex((x) => x.id === sid);
            if (idx >= 0) S.browseData[idx] = res.scholarship;
          }
          render();
          openScholarshipModal(sid);
        } catch (err) {
          showToast(err.message);
          actionEl.disabled = false;
          actionEl.textContent = "↻ Check Live Site";
        }
      } else if (action === "copy-url") {
        try {
          await navigator.clipboard.writeText(actionEl.getAttribute("data-url"));
          showToast("Official link copied!");
        } catch {
          showToast("Could not copy link.");
        }
      } else if (action === "delete-community") {
        const sid = actionEl.getAttribute("data-sch-id");
        try {
          await Api.deleteScholarship(sid);
          closeModal();
          showToast("Community scheme deleted.");
          S.stats = await Api.getStats();
          if (S.route === "browse") await loadBrowse();
          if (S.route === "results") await runMatch(false);
          render();
        } catch (err) {
          showToast(err.message);
        }
      } else if (action === "toggle-bookmark") {
        const key = actionEl.getAttribute("data-key");
        const exists = S.bookmarks.find((b) => b.item_key === key);
        try {
          if (exists) {
            await Api.removeBookmark(exists.id);
            showToast("Removed from saved.");
          } else {
            await Api.addBookmark({
              item_kind: actionEl.getAttribute("data-kind") || "scholarship",
              item_key: key,
              title: actionEl.getAttribute("data-title"),
              provider: actionEl.getAttribute("data-provider"),
              url: actionEl.getAttribute("data-url"),
              type: actionEl.getAttribute("data-type"),
              award_amount: actionEl.getAttribute("data-award"),
              deadline_window: actionEl.getAttribute("data-deadline"),
            });
            showToast("Saved to your bookmarks!");
          }
          await syncUserData();
          if (!document.getElementById("modal-root").hidden && actionEl.getAttribute("data-kind") === "scholarship") {
            actionEl.textContent = exists ? "Save Scholarship" : "Saved ✓";
          }
          render();
        } catch (err) {
          showToast(err.message);
        }
      }
    });

    document.getElementById("modal-root")?.addEventListener("click", (e) => {
      if (e.target.id === "modal-root") closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeModal();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openCommandPalette();
      }
    });
    document.getElementById("btn-cmd-open")?.addEventListener("click", openCommandPalette);
    document.getElementById("btn-theme-toggle")?.addEventListener("click", toggleTheme);
    document.getElementById("btn-submit-open")?.addEventListener("click", openAddSchemeModal);
    document.getElementById("btn-auth-open")?.addEventListener("click", () => openAuthModal("login"));
    document.getElementById("btn-mobile-menu")?.addEventListener("click", () => {
      document.getElementById("nav-links")?.classList.toggle("open");
    });

    window.addEventListener("hashchange", async () => {
      const h = (window.location.hash || "#home").slice(1);
      if (h === S.route) return;
      if (h === "browse" && !S.browseData.length) await loadBrowse();
      if (h === "portals" && !S.portalsData.length) await loadPortals();
      if (h === "history") await loadHistory();
      if (h === "dashboard") await loadAnalytics();
      S.route = ["home", "results", "browse", "deadlines", "portals", "discover", "history", "saved", "dashboard"].includes(h) ? h : "home";
      updateNav();
      render();
    });
  }

  // ---------- Bootstrap ----------
  async function init() {
    initTheme();
    bindGlobalEvents();
    try {
      await Api.heartbeat("home", S.profile.country, S.profile.state).catch(() => {});
      const [opts, stats, meRes, quickRes] = await Promise.all([
        Api.getOptions(),
        Api.getStats(),
        Api.me().catch(() => ({ user: null })),
        Api.getScholarships().catch(() => ({ scholarships: [] })),
      ]);
      S.options = opts;
      S.stats = stats;
      S.user = meRes.user || null;
      S.allQuickScholarships = quickRes.scholarships || [];
      await syncUserData();
      if (S.profileCompleted) {
        S.matchData = await Api.match(S.profile).catch(() => null);
      }

      // Keep visitor presence active every 60s
      setInterval(() => {
        Api.heartbeat(S.route, S.profile.country, S.profile.state).catch(() => {});
      }, 60000);

      const hashRoute = (window.location.hash || "#home").slice(1);
      if (hashRoute === "browse") {
        await loadBrowse();
        S.route = "browse";
      } else if (hashRoute === "portals") {
        await loadPortals();
        S.route = "portals";
      } else if (hashRoute === "discover") {
        S.matchData = await Api.match(S.profile).catch(() => null);
        S.route = "discover";
      } else if (hashRoute === "deadlines") {
        S.route = "deadlines";
      } else if (hashRoute === "history") {
        await loadHistory();
        S.route = "history";
      } else if (hashRoute === "saved") {
        S.route = "saved";
      } else if (hashRoute === "dashboard") {
        await loadAnalytics();
        S.route = "dashboard";
      } else {
        S.route = "home";
      }
      updateNav();
      render();
    } catch (err) {
      document.getElementById("app-main").innerHTML = `
        <div class="container">
          <div class="empty-state">
            <h3>Start the backend to open Scholarship Finder</h3>
            <p>${esc(err.message)}. On Windows, double-click <strong>start.bat</strong> in the project folder — or run <code>python app.py</code> in a terminal — then open <strong>http://127.0.0.1:8000</strong>.</p>
          </div>
        </div>
      `;
    }
  }

  init();
})();
