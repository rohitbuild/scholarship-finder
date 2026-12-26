/* Dual-mode API client for Scholarship Finder:
 * - Uses Python/SQLite REST API (/api/*) on localhost & Render.com
 * - Automatically falls back to static JSON + localStorage engine on GitHub Pages
 */
(function () {
  const CLIENT_ID_KEY = "sf_client_id";
  const TOKEN_KEY = "sf_auth_token";
  const LOCAL_BM_KEY = "sf_static_bookmarks";
  const LOCAL_PROF_KEY = "sf_static_profiles";
  const LOCAL_HIST_KEY = "sf_static_history";
  const LOCAL_USER_KEY = "sf_static_user";

  const IS_GITHUB_PAGES = /\.github\.io$/i.test(window.location.hostname);
  const API_BASE = window.location.protocol === "file:" ? "http://127.0.0.1:8000" : "";
  let staticMode = IS_GITHUB_PAGES;
  let staticCache = null;

  const INR_RATE = { INR: 1, USD: 84, GBP: 106, CAD: 61, EUR: 91, AUD: 55 };
  const LEVEL_ORDER = ["class_1_8", "class_9_10", "class_11_12", "diploma_iti", "ug", "pg", "phd", "postdoc"];

  function getClientId() {
    let cid = localStorage.getItem(CLIENT_ID_KEY);
    if (!cid || cid.length < 10) {
      cid = "sf_" + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36));
      localStorage.setItem(CLIENT_ID_KEY, cid);
    }
    return cid;
  }

  function getToken() { return localStorage.getItem(TOKEN_KEY) || ""; }
  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  function readLS(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; } catch { return fallback; }
  }
  function writeLS(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
  }

  async function ensureStaticData() {
    if (staticCache) return staticCache;
    const [options, scholarships, portals] = await Promise.all([
      fetch("data/options.json").then((r) => r.json()),
      fetch("data/scholarships.json").then((r) => r.json()),
      fetch("data/portals.json").then((r) => r.json()),
    ]);
    staticCache = { options, scholarships, portals };
    return staticCache;
  }

  function googleUrl(q) {
    return "https://www.google.com/search?q=" + encodeURIComponent(q);
  }

  function buildStaticSearchLinks(profile = {}, customQuery = "") {
    const country = String(profile.country || "India");
    const state = profile.state && profile.state !== "All" ? profile.state : "";
    const level = profile.level ? profile.level.replace(/_/g, " ") : "student";
    const cat = profile.category && profile.category !== "General" ? profile.category : "";
    const stream = profile.stream && !["Any", "General"].includes(profile.stream) ? profile.stream : "";
    const base = customQuery.trim() || ["scholarship", level, stream, cat, state, country, "apply"].filter(Boolean).join(" ");
    return [
      { label: "All Google Results", category: "Google", query: base, url: googleUrl(base), description: "Search every scholarship result across Google." },
      { label: "Buddy4Study Live Index", category: "Buddy4Study", query: `${base} site:buddy4study.com`, url: googleUrl(`${base} site:buddy4study.com`), description: "Corporate, foundation & NGO scholarships on Buddy4Study." },
      { label: "Vidyasaarathi CSR Index", category: "Vidyasaarathi", query: `${base} site:vidyasaarathi.co.in`, url: googleUrl(`${base} site:vidyasaarathi.co.in`), description: "Protean corporate-funded scholarships on Vidyasaarathi." },
      { label: "NSP & Official Govt Portals", category: "Govt Portals", query: `${base} site:scholarships.gov.in OR site:gov.in`, url: googleUrl(`${base} site:scholarships.gov.in OR site:gov.in`), description: "Strictly official Indian Central & State portals." },
      { label: "myScheme Govt Discovery", category: "myScheme", query: `${base} site:myscheme.gov.in`, url: googleUrl(`${base} site:myscheme.gov.in`), description: "Search verified government schemes on myScheme.gov.in." },
      { label: "Study Abroad & Global", category: "International", query: `fully funded international scholarship ${stream} ${level}`, url: googleUrl(`fully funded international scholarship ${stream} ${level}`), description: "Chevening, Rhodes, Fulbright, DAAD, MEXT & Erasmus+." },
    ];
  }

  function clientMatch(scholarships, profile) {
    const country = profile.country || "India";
    const state = profile.state || "All";
    const level = profile.level || "";
    const stream = profile.stream || "Any";
    const category = profile.category || "General";
    const gender = profile.gender || "All";
    const scope = profile.study_scope || "both";
    const incNum = profile.annual_income !== "" && profile.annual_income != null ? Number(profile.annual_income) * (INR_RATE[profile.currency || "INR"] || 1) : null;
    const pctVal = [profile.percentage, profile.pct_12, profile.pct_10].find((v) => v !== "" && v != null && !Number.isNaN(Number(v)));
    const effPct = pctVal != null ? Number(pctVal) : null;
    const userTags = new Set(profile.special_tags || []);
    if (profile.residence_area === "rural") userTags.add("rural");
    if (profile.institution_type === "govt") userTags.add("govt_school");
    if (profile.institution_type === "premier") userTags.add("premier_institute");
    if (profile.guardian_education === "non_graduate") userTags.add("first_gen");

    const results = [];
    for (const s of scholarships) {
      let score = 0, maxScore = 0, hardFail = false, softMiss = 0;
      const checks = [];
      const isGlobal = s.country === "International";
      if (s.type === "state") {
        if (s.country !== country) continue;
        if (state !== "All" && !s.states.includes("All") && !s.states.includes(state)) continue;
        score += 20; maxScore += 20;
        checks.push({ criterion: "State Domicile", status: "pass", detail: `Open to ${s.states.slice(0, 3).join(", ")}` });
      } else if (isGlobal) {
        if (scope === "domestic") { softMiss++; maxScore += 15; checks.push({ criterion: "Study Destination", status: "warn", detail: "International / abroad programme" }); }
        else { score += 18; maxScore += 18; checks.push({ criterion: "Country / Scope", status: "pass", detail: "Open to international applicants" }); }
      } else {
        if (s.country !== country && s.study_scope === "domestic") continue;
        if (!s.states.includes("All") && state !== "All" && !s.states.includes(state)) continue;
        score += 15; maxScore += 15;
        checks.push({ criterion: "Country / Region", status: "pass", detail: `Covers ${s.states.includes("All") ? s.country : state}` });
      }

      if (level) {
        maxScore += 24;
        if (s.levels.includes("All") || s.levels.includes(level)) { score += 24; checks.push({ criterion: "Class / Level", status: "pass", detail: "Matches your current standard" }); }
        else {
          const i = LEVEL_ORDER.indexOf(level);
          const adj = i >= 0 && s.levels.some((lv) => LEVEL_ORDER.includes(lv) && Math.abs(LEVEL_ORDER.indexOf(lv) - i) === 1);
          if (adj) { softMiss++; score += 6; checks.push({ criterion: "Class / Level", status: "warn", detail: "Adjacent class / degree stage" }); }
          else { hardFail = true; checks.push({ criterion: "Class / Level", status: "fail", detail: "Different education stage" }); }
        }
      }
      if (category) {
        maxScore += 20;
        if (s.categories.includes("All") || s.categories.includes(category) || (category === "EWS" && s.categories.includes("General"))) {
          score += 20; checks.push({ criterion: "Category", status: "pass", detail: s.categories.includes("All") ? "Open to all categories" : `Eligible for ${category}` });
        } else { hardFail = true; checks.push({ criterion: "Category", status: "fail", detail: `Restricted to ${s.categories.join(", ")}` }); }
      }
      if (gender !== "All") {
        maxScore += 14;
        if (s.genders.includes("All") || s.genders.includes(gender)) { score += 14; checks.push({ criterion: "Gender", status: "pass", detail: s.genders.includes("All") ? "Open to all genders" : `For ${s.genders.join(", ")}` }); }
        else { hardFail = true; checks.push({ criterion: "Gender", status: "fail", detail: `Only for ${s.genders.join(", ")}` }); }
      }
      if (stream !== "Any") {
        maxScore += 12;
        if (s.streams.includes("Any") || s.streams.includes("General") || s.streams.includes(stream)) { score += 12; checks.push({ criterion: "Stream", status: "pass", detail: `Covers ${stream}` }); }
        else { softMiss++; checks.push({ criterion: "Stream", status: "warn", detail: `Focused on ${s.streams.slice(0, 3).join(", ")}` }); }
      }
      if (s.income_max_inr != null) {
        maxScore += 18;
        if (incNum == null) { score += 9; checks.push({ criterion: "Family Income", status: "info", detail: `Limit: ≤ ₹${Number(s.income_max_inr).toLocaleString()}/yr` }); }
        else if (incNum <= s.income_max_inr) { score += 18; checks.push({ criterion: "Family Income", status: "pass", detail: `Within ₹${Number(s.income_max_inr).toLocaleString()}/yr cap` }); }
        else if (incNum <= s.income_max_inr * 1.25) { softMiss++; score += 7; checks.push({ criterion: "Family Income", status: "warn", detail: "Slightly above typical income limit" }); }
        else { hardFail = true; checks.push({ criterion: "Family Income", status: "fail", detail: `Requires ≤ ₹${Number(s.income_max_inr).toLocaleString()}/yr` }); }
      }
      if (s.min_percentage != null) {
        maxScore += 14;
        if (effPct == null) { score += 7; checks.push({ criterion: "Academic Score", status: "info", detail: `Min ${s.min_percentage}% required` }); }
        else if (effPct >= s.min_percentage) { score += 14; checks.push({ criterion: "Academic Score", status: "pass", detail: `${effPct}% meets ${s.min_percentage}% cutoff` }); }
        else if (effPct >= s.min_percentage - 7) { softMiss++; score += 6; checks.push({ criterion: "Academic Score", status: "warn", detail: `Close to ${s.min_percentage}% cutoff` }); }
        else { hardFail = true; checks.push({ criterion: "Academic Score", status: "fail", detail: `Needs at least ${s.min_percentage}%` }); }
      }
      if (hardFail && !profile.include_not_eligible) continue;
      const pctScore = maxScore ? Math.round((score / maxScore) * 100) : 80;
      const eligibility_status = hardFail ? "not_eligible" : (softMiss === 0 && pctScore >= 70 ? "eligible" : "almost_eligible");
      results.push({ ...s, match_score: pctScore, eligibility_status, checks });
    }
    results.sort((a, b) => (a.eligibility_status === b.eligibility_status ? b.match_score - a.match_score : a.eligibility_status === "eligible" ? -1 : b.eligibility_status === "eligible" ? 1 : 0));
    const counts = {
      total: results.length,
      eligible: results.filter((r) => r.eligibility_status === "eligible").length,
      almost_eligible: results.filter((r) => r.eligibility_status === "almost_eligible").length,
      central: results.filter((r) => r.type === "central").length,
      state: results.filter((r) => r.type === "state").length,
      private: results.filter((r) => r.type === "private").length,
      international: results.filter((r) => r.type === "international").length,
    };
    return { results, counts };
  }

  async function request(path, options = {}) {
    if (staticMode) throw new Error("STATIC_MODE");
    const headers = {
      "Content-Type": "application/json",
      "X-Client-Id": getClientId(),
      ...(options.headers || {}),
    };
    const token = getToken();
    if (token) headers["Authorization"] = "Bearer " + token;
    const resp = await fetch(API_BASE + path, { ...options, headers });
    let data = {};
    try { data = await resp.json(); } catch { data = {}; }
    if (!resp.ok) throw new Error(data.error || `Request failed (${resp.status})`);
    return data;
  }

  async function tryApi(fn, fallbackFn) {
    if (staticMode) return fallbackFn();
    try { return await fn(); }
    catch (err) {
      // Only switch automatically if network/server unreachable on GET boot
      if (err instanceof TypeError || err.message === "STATIC_MODE") {
        staticMode = true;
        return fallbackFn();
      }
      throw err;
    }
  }

  window.SFApi = {
    getClientId,
    getToken,
    setToken,
    isStaticMode: () => staticMode,
    getOptions: () => tryApi(() => request("/api/options"), async () => (await ensureStaticData()).options),
    getHealth: () => tryApi(() => request("/api/health"), async () => {
      const d = await ensureStaticData();
      return { status: "static", scholarships: d.scholarships.length, portals: d.portals.length };
    }),
    getStats: () => tryApi(() => request("/api/stats"), async () => {
      const d = await ensureStaticData();
      const by_type = {};
      for (const s of d.scholarships) by_type[s.type] = (by_type[s.type] || 0) + 1;
      const profs = readLS(LOCAL_PROF_KEY, []);
      const hist = readLS(LOCAL_HIST_KEY, { match_history: [], web_history: [] });
      return {
        total_scholarships: d.scholarships.length,
        by_type,
        total_portals: d.portals.length,
        state_portals: d.portals.filter((p) => p.region_type === "state").length,
        community_added: 0,
        active_now: 1,
        total_profiles: profs.length,
        total_users: readLS(LOCAL_USER_KEY, null) ? 1 : 0,
        total_matches: hist.match_history.length,
      };
    }),
    getAnalytics: () => tryApi(() => request("/api/analytics"), async () => {
      const d = await ensureStaticData();
      const bm = readLS(LOCAL_BM_KEY, []);
      const profs = readLS(LOCAL_PROF_KEY, []);
      const hist = readLS(LOCAL_HIST_KEY, { match_history: [], web_history: [] });
      const stCount = {}, catCount = {}, lvCount = {};
      for (const h of hist.match_history) {
        stCount[h.state || "All"] = (stCount[h.state || "All"] || 0) + 1;
        catCount[h.category || "General"] = (catCount[h.category || "General"] || 0) + 1;
        lvCount[h.level_label || "UG"] = (lvCount[h.level_label || "UG"] || 0) + 1;
      }
      const toArr = (obj) => Object.entries(obj).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
      const u = readLS(LOCAL_USER_KEY, null);
      return {
        summary: {
          active_now: 1, active_24h: 1, total_visitors: 1,
          total_users: u ? 1 : 0, total_profiles: profs.length, total_bookmarks: bm.length,
          total_matches: hist.match_history.length, total_web_searches: hist.web_history.length,
          total_scholarships: d.scholarships.length, community_added: 0, total_portals: d.portals.length,
        },
        top_states: toArr(stCount), by_category: toArr(catCount), by_level: toArr(lvCount),
        recent_profiles: profs.map((p) => ({ ...p, country: p.profile.country, state: p.profile.state, level: p.profile.level, category: p.profile.category, pct_10: p.profile.pct_10 || "", pct_12: p.profile.pct_12 || "" })),
        recent_matches: hist.match_history.slice(0, 15),
        recent_users: u ? [{ name: u.name, email_masked: u.email.replace(/(.{2}).+(@.+)/, "$1***$2"), created_at: u.created_at || "Active" }] : [],
        active_sessions: [{ visitor_id: getClientId().slice(0, 12), kind: u ? "Registered User" : "Browser Session", last_page: "active", location: "This Device", last_seen_at: "Just now" }],
      };
    }),
    getHistory: () => tryApi(() => request("/api/history"), async () => {
      const h = readLS(LOCAL_HIST_KEY, { match_history: [], web_history: [] });
      return { ...h, total: h.match_history.length + h.web_history.length };
    }),
    deleteHistoryItem: (id, kind = "match") => tryApi(
      () => request("/api/history/" + encodeURIComponent(String(id)) + "?kind=" + encodeURIComponent(kind), { method: "DELETE" }),
      async () => {
        const h = readLS(LOCAL_HIST_KEY, { match_history: [], web_history: [] });
        if (kind === "web") h.web_history = h.web_history.filter((x) => String(x.id) !== String(id));
        else h.match_history = h.match_history.filter((x) => String(x.id) !== String(id));
        writeLS(LOCAL_HIST_KEY, h);
        return { ok: true };
      }
    ),
    clearHistory: () => tryApi(() => request("/api/history", { method: "DELETE" }), async () => {
      writeLS(LOCAL_HIST_KEY, { match_history: [], web_history: [] });
      return { ok: true };
    }),
    heartbeat: (page = "home", country = "", state = "") => tryApi(
      () => request("/api/heartbeat", { method: "POST", body: JSON.stringify({ page, country, state }) }),
      async () => ({ ok: true, active_now: 1 })
    ),
    getScholarships: (params = {}) => tryApi(() => {
      const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null)).toString();
      return request("/api/scholarships" + (qs ? "?" + qs : ""));
    }, async () => {
      const d = await ensureStaticData();
      let items = d.scholarships;
      if (params.type) items = items.filter((s) => s.type === params.type);
      if (params.country && params.country !== "All") items = items.filter((s) => s.country === params.country || s.country === "International");
      if (params.level && params.level !== "All") items = items.filter((s) => s.levels.includes("All") || s.levels.includes(params.level));
      if (params.q) {
        const q = params.q.toLowerCase();
        items = items.filter((s) => `${s.title} ${s.provider} ${s.description} ${s.portal_name} ${(s.states || []).join(" ")} ${(s.categories || []).join(" ")}`.toLowerCase().includes(q));
      }
      return { scholarships: items, total: items.length };
    }),
    getScholarship: (id) => tryApi(() => request("/api/scholarships/" + encodeURIComponent(id)), async () => {
      const d = await ensureStaticData();
      const s = d.scholarships.find((x) => x.id === id);
      if (!s) throw new Error("Scholarship not found.");
      return s;
    }),
    syncDates: (id) => tryApi(
      () => request("/api/scholarships/" + encodeURIComponent(id) + "/sync-dates", { method: "POST", body: "{}" }),
      async () => ({ synced: false, message: "Live HTML date syncing runs on the Python backend. Showing verified 2026–27 portal date." })
    ),
    createScholarship: (payload) => request("/api/scholarships", { method: "POST", body: JSON.stringify(payload) }),
    deleteScholarship: (id) => request("/api/scholarships/" + encodeURIComponent(id), { method: "DELETE" }),
    match: (profile) => tryApi(
      () => request("/api/match", { method: "POST", body: JSON.stringify(profile) }),
      async () => {
        const d = await ensureStaticData();
        const out = clientMatch(d.scholarships, profile);
        const recState = d.portals.filter((p) => p.region_type === "state" && p.state === profile.state);
        const recCentral = d.portals.filter((p) => p.region_type === "central").slice(0, 4);
        const recPriv = d.portals.filter((p) => p.region_type === "private").slice(0, 3);
        const h = readLS(LOCAL_HIST_KEY, { match_history: [], web_history: [] });
        h.match_history.unshift({
          id: Date.now(), country: profile.country || "India", state: profile.state || "All",
          level: profile.level, level_label: (profile.level || "ug").toUpperCase(),
          category: profile.category || "General", results_count: out.counts.total,
          profile: { ...profile }, created_at: new Date().toISOString().slice(0, 16).replace("T", " "),
        });
        h.match_history = h.match_history.slice(0, 40);
        writeLS(LOCAL_HIST_KEY, h);
        return { ...out, recommended_portals: [...recState, ...recCentral, ...recPriv], google_links: buildStaticSearchLinks(profile) };
      }
    ),
    discover: (profile, query = "", limit = 10, source = "all") => tryApi(
      () => request("/api/discover", { method: "POST", body: JSON.stringify({ profile, query, limit, source }) }),
      async () => {
        const links = buildStaticSearchLinks(profile, query);
        const h = readLS(LOCAL_HIST_KEY, { match_history: [], web_history: [] });
        const q = query.trim() || `${profile.state || "India"} ${profile.category || ""} scholarship`;
        h.web_history.unshift({ id: Date.now(), query: q, provider: source === "all" ? "Google Search Packs" : source, results_count: links.length, created_at: new Date().toISOString().slice(0, 16).replace("T", " ") });
        h.web_history = h.web_history.slice(0, 40);
        writeLS(LOCAL_HIST_KEY, h);
        return { query: q, provider: "Multi-Source Search Packs (Buddy4Study, Vidyasaarathi, myScheme, Google)", results: [], google_links: links, notice: "Static demo mode: open any tailored one-click search pack below to browse Buddy4Study, Vidyasaarathi, myScheme & Google live!" };
      }
    ),
    getPortals: (params = {}) => tryApi(() => {
      const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null)).toString();
      return request("/api/portals" + (qs ? "?" + qs : ""));
    }, async () => {
      const d = await ensureStaticData();
      let portals = d.portals;
      if (params.type) portals = portals.filter((p) => p.region_type === params.type);
      if (params.q) {
        const q = params.q.toLowerCase();
        portals = portals.filter((p) => `${p.name} ${p.state} ${p.country} ${p.description} ${p.schemes_note}`.toLowerCase().includes(q));
      }
      return { portals, total: portals.length };
    }),
    getBookmarks: () => tryApi(() => request("/api/bookmarks"), async () => {
      const b = readLS(LOCAL_BM_KEY, []);
      return { bookmarks: b, total: b.length };
    }),
    addBookmark: (item) => tryApi(() => request("/api/bookmarks", { method: "POST", body: JSON.stringify(item) }), async () => {
      const list = readLS(LOCAL_BM_KEY, []);
      const idx = list.findIndex((x) => x.item_key === item.item_key);
      const rec = { ...item, id: idx >= 0 ? list[idx].id : Date.now() };
      if (idx >= 0) list[idx] = rec; else list.unshift(rec);
      writeLS(LOCAL_BM_KEY, list);
      return { bookmark: rec };
    }),
    removeBookmark: (idOrKey) => tryApi(() => request("/api/bookmarks/" + encodeURIComponent(String(idOrKey)), { method: "DELETE" }), async () => {
      const list = readLS(LOCAL_BM_KEY, []).filter((x) => String(x.id) !== String(idOrKey) && x.item_key !== String(idOrKey));
      writeLS(LOCAL_BM_KEY, list);
      return { ok: true };
    }),
    getProfiles: () => tryApi(() => request("/api/profiles"), async () => ({ profiles: readLS(LOCAL_PROF_KEY, []) })),
    saveProfile: (label, profile) => tryApi(() => request("/api/profiles", { method: "POST", body: JSON.stringify({ label, profile }) }), async () => {
      const list = readLS(LOCAL_PROF_KEY, []);
      const rec = { id: Date.now(), label, profile, created_at: new Date().toISOString().slice(0, 10) };
      list.unshift(rec);
      writeLS(LOCAL_PROF_KEY, list);
      return rec;
    }),
    deleteProfile: (id) => tryApi(() => request("/api/profiles/" + encodeURIComponent(String(id)), { method: "DELETE" }), async () => {
      writeLS(LOCAL_PROF_KEY, readLS(LOCAL_PROF_KEY, []).filter((x) => String(x.id) !== String(id)));
      return { ok: true };
    }),
    me: () => tryApi(() => request("/api/auth/me"), async () => ({ user: readLS(LOCAL_USER_KEY, null) })),
    register: (payload) => tryApi(() => request("/api/auth/register", { method: "POST", body: JSON.stringify(payload) }), async () => {
      const user = { id: Date.now(), name: payload.name, email: payload.email, phone: payload.phone || "", preferred_state: payload.preferred_state || "", role: payload.role || "student", created_at: new Date().toISOString().slice(0, 10) };
      writeLS(LOCAL_USER_KEY, user);
      return { user, token: "static_demo_session" };
    }),
    login: (payload) => tryApi(() => request("/api/auth/login", { method: "POST", body: JSON.stringify(payload) }), async () => {
      const saved = readLS(LOCAL_USER_KEY, null);
      if (!saved || saved.email.toLowerCase() !== payload.email.toLowerCase()) throw new Error("No local account found for this email in GitHub Pages demo mode. Use Create Account.");
      return { user: saved, token: "static_demo_session" };
    }),
    updateAccount: (payload) => tryApi(() => request("/api/auth/profile", { method: "POST", body: JSON.stringify(payload) }), async () => {
      const u = { ...(readLS(LOCAL_USER_KEY, {}) || {}), ...payload };
      writeLS(LOCAL_USER_KEY, u);
      return { user: u };
    }),
    changePassword: (payload) => tryApi(() => request("/api/auth/change-password", { method: "POST", body: JSON.stringify(payload) }), async () => ({ ok: true })),
    logout: () => tryApi(() => request("/api/auth/logout", { method: "POST", body: "{}" }), async () => {
      return { ok: true };
    }),
  };
})();
