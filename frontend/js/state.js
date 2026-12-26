/* Shared reactive app state and helpers */
(function () {
  const PROFILE_STORAGE_KEY = "sf_last_profile";
  const PROFILE_DONE_KEY = "sf_profile_completed";

  const DEFAULT_PROFILE = {
    full_name: "",
    dob: "",
    country: "India",
    state: "Maharashtra",
    district: "",
    residence_area: "urban",
    level: "ug",
    stream: "Engineering",
    institution_type: "govt",
    institution_state: "Same as Domicile",
    mode_of_study: "regular",
    hosteler_status: "day_scholar",
    study_year: "1st Year",
    study_scope: "both",
    board_10: "State Board",
    pass_year_10: "",
    pct_10: "",
    board_12: "State Board",
    pass_year_12: "",
    pct_12: "",
    percentage: "",
    exam_qualified: "None",
    has_active_scholarship: "no",
    category: "General",
    minority_group: "",
    gender: "All",
    currency: "INR",
    annual_income: "250000",
    parent_occupation: "Other / Prefer not to say",
    guardian_education: "graduate",
    has_aadhaar_otr: false,
    has_dbt_bank: false,
    has_income_caste_cert: false,
    special_tags: [],
    keyword: "",
    include_not_eligible: false,
  };

  function loadSavedProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PROFILE };
      return { ...DEFAULT_PROFILE, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_PROFILE };
    }
  }

  function persistProfile(profile) {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      /* ignore storage quota issues */
    }
  }

  window.SFState = {
    route: "home",
    options: null,
    stats: null,
    user: null,
    profile: loadSavedProfile(),
    profileCompleted: localStorage.getItem(PROFILE_DONE_KEY) === "1",
    setProfileCompleted(done) {
      this.profileCompleted = Boolean(done);
      try { localStorage.setItem(PROFILE_DONE_KEY, done ? "1" : "0"); } catch { /* ignore */ }
    },
    editingProfile: false,
    discoverSource: "all",
    matchData: null,
    matchFilter: {
      tab: "all",       // all | central | state | private | international | web
      status: "all",    // all | eligible | almost_eligible
      deadline: "all",  // all | open | closing_soon
      search: "",
      sort: "score",
    },
    browseData: [],
    browseFilter: {
      type: "all",
      country: "All",
      level: "All",
      q: "",
    },
    portalsData: [],
    portalFilter: {
      type: "all",
      country: "All",
      q: "",
    },
    discoverData: null,
    discoverQuery: "",
    discoverLoading: false,
    bookmarks: [],
    savedProfiles: [],
    analyticsData: null,
    historyData: { match_history: [], web_history: [], total: 0 },
    historyTab: "match", // match | web
    docVault: (() => {
      try { return JSON.parse(localStorage.getItem("sf_doc_vault") || "{}"); } catch { return {}; }
    })(),
    allQuickScholarships: [],
    compareIds: [],
    resultsView: "grid", // grid | table
    browseView: "grid",  // grid | table
    wizardStep: 1,
    extraOpen: false,
    DEFAULT_PROFILE,
    persistProfile,
  };
})();
