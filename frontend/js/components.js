/* Reusable, XSS-safe UI component renderers for Scholarship Finder */
(function () {
  function esc(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    try {
      const base = window.location.protocol.startsWith("http")
        ? window.location.origin
        : "http://127.0.0.1:8000";
      const parsed = new URL(String(url || ""), base);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch {
      /* invalid */
    }
    return "#";
  }

  function typeLabel(t) {
    switch (t) {
      case "central": return "Central Govt";
      case "state": return "State Govt";
      case "private": return "Private / NGO";
      case "international": return "International";
      default: return "Web Result";
    }
  }

  function statusLabel(s) {
    switch (s) {
      case "eligible": return "Eligible";
      case "almost_eligible": return "Almost Eligible";
      case "not_eligible": return "Not Eligible";
      default: return "Check Criteria";
    }
  }

  function statusIcon(st) {
    if (st === "pass") return '<span class="dot-check dot-pass" aria-label="Matched">✓</span>';
    if (st === "warn") return '<span class="dot-check dot-warn" aria-label="Close">!</span>';
    if (st === "fail") return '<span class="dot-check dot-fail" aria-label="Missed">✕</span>';
    return '<span class="dot-check dot-info" aria-label="Info">•</span>';
  }

  function bookmarkIcon(filled) {
    return filled
      ? '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
  }

  function isBookmarked(itemKey) {
    return window.SFState.bookmarks.some((b) => b.item_key === itemKey);
  }

  function isCompared(id) {
    return (window.SFState.compareIds || []).includes(id);
  }

  function scholarshipCard(sch, showMatch = true) {
    const saved = isBookmarked(sch.id);
    const compared = isCompared(sch.id);
    const checks = Array.isArray(sch.checks) ? sch.checks.slice(0, 3) : [];
    const fillClass =
      sch.eligibility_status === "almost_eligible"
        ? "almost"
        : sch.eligibility_status === "not_eligible"
          ? "miss"
          : "";
    const url = safeUrl(sch.official_url);
    const initials = String(sch.provider || "SF")
      .replace(/[^A-Za-z0-9\s]/g, "")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || "")
      .join("")
      .toUpperCase() || "SF";

    return `
      <article class="sch-card" data-sch-id="${esc(sch.id)}">
        <div class="sch-top">
          <div class="sch-badges">
            <span class="badge badge-${esc(sch.type)}">${esc(typeLabel(sch.type))}</span>
            ${showMatch && sch.eligibility_status ? `<span class="badge badge-${esc(sch.eligibility_status)}">${esc(statusLabel(sch.eligibility_status))}</span>` : ""}
            ${sch.source_status === "community" ? `<span class="badge badge-community">Community</span>` : ""}
          </div>
          <div class="card-actions-mini">
            <label class="compare-chk" title="Select up to 3 schemes to compare">
              <input type="checkbox" data-action="toggle-compare" data-sch-id="${esc(sch.id)}" ${compared ? "checked" : ""} />
              <span>Compare</span>
            </label>
            <button
              class="bookmark-btn ${saved ? "saved" : ""}"
              type="button"
              data-action="toggle-bookmark"
              data-kind="scholarship"
              data-key="${esc(sch.id)}"
              data-title="${esc(sch.title)}"
              data-provider="${esc(sch.provider)}"
              data-url="${esc(url)}"
              data-type="${esc(sch.type)}"
              data-award="${esc(sch.award_amount)}"
              data-deadline="${esc(sch.apply_end_date || sch.deadline_window)}"
              title="${saved ? "Remove bookmark" : "Save scholarship"}"
              aria-label="${saved ? "Remove bookmark" : "Save scholarship"}"
            >${bookmarkIcon(saved)}</button>
          </div>
        </div>

        <div class="sch-head-row">
          <span class="provider-logo ${esc(sch.type)}" aria-hidden="true">${esc(initials)}</span>
          <div style="min-width:0;">
            <h3 class="sch-title">${esc(sch.title)}</h3>
            <p class="sch-provider">${esc(sch.provider)} · ${esc(sch.portal_name)}</p>
          </div>
        </div>

        <div class="sch-meta">
          <div class="meta-item">
            <span class="meta-label">Award / Benefit</span>
            <span class="meta-value">${esc(sch.award_amount)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Typical Window</span>
            <span class="meta-value">${esc(sch.deadline_window)}</span>
          </div>
        </div>

        ${showMatch && typeof sch.match_score === "number" ? `
          <div class="match-bar-wrap">
            <div class="match-bar"><div class="match-bar-fill ${fillClass}" style="width:${Math.max(8, Math.min(100, sch.match_score))}%"></div></div>
            <span class="match-pct">${sch.match_score}% match</span>
          </div>
        ` : ""}

        ${checks.length ? `
          <ul class="criteria-preview">
            ${checks.map((c) => `<li>${statusIcon(c.status)}<span><strong>${esc(c.criterion)}:</strong> ${esc(c.detail)}</span></li>`).join("")}
          </ul>
        ` : `
          <ul class="criteria-preview">
            ${(sch.eligibility_summary || []).slice(0, 3).map((line) => `<li><span class="dot-check dot-pass">•</span><span>${esc(line)}</span></li>`).join("")}
          </ul>
        `}

        ${(() => {
          const ds = sch.deadline_status || { code: "check", label: "Check Official Site" };
          const srcText = sch.dates_source ? `Source: ${sch.dates_source}` : "Verify final date on official portal";
          return `
            <div class="date-bar-wrap">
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
              <div class="date-bar-meta">
                <span>${esc(srcText)}</span>
                <span class="deadline-badge ${esc(ds.code)}">${esc(ds.label)}</span>
              </div>
            </div>
          `;
        })()}

        <div class="sch-footer">
          <button class="btn btn-outline btn-sm" type="button" data-action="view-details" data-sch-id="${esc(sch.id)}">
            View Details
          </button>
          <a class="btn btn-orange btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
            Apply Now ↗
          </a>
        </div>
      </article>
    `;
  }

  function portalCard(portal) {
    const url = safeUrl(portal.url);
    const secUrl = portal.secondary_url ? safeUrl(portal.secondary_url) : null;
    return `
      <article class="portal-card">
        <div class="sch-badges">
          <span class="badge badge-${esc(portal.region_type)}">${esc(typeLabel(portal.region_type))}</span>
          <span class="badge badge-web">${esc(portal.state === "All" ? portal.country : portal.state)}</span>
        </div>
        <h3>${esc(portal.name)}</h3>
        <p>${esc(portal.description)}</p>
        ${portal.schemes_note ? `<div class="portal-schemes-note"><strong>Covers:</strong> ${esc(portal.schemes_note)}</div>` : ""}
        <div class="portal-card-links">
          <a class="btn btn-primary btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open Portal ↗</a>
          ${secUrl ? `<a class="btn btn-outline btn-sm" href="${esc(secUrl)}" target="_blank" rel="noopener noreferrer">${esc(portal.secondary_label || "Related Link")} ↗</a>` : ""}
        </div>
      </article>
    `;
  }

  function googlePackCard(pack) {
    const url = safeUrl(pack.url);
    return `
      <a class="google-pack-card" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
        <div class="sch-badges">
          <span class="badge badge-web">${esc(pack.category)}</span>
        </div>
        <h4>${esc(pack.label)} ↗</h4>
        <p>${esc(pack.description)}</p>
        <span style="font-size:0.75rem;color:var(--primary);font-weight:600;margin-top:auto;">Search Google for this pack →</span>
      </a>
    `;
  }

  function webResultCard(res) {
    const url = safeUrl(res.url);
    const saved = isBookmarked(url);
    return `
      <article class="web-result-card">
        <div style="flex:1;min-width:0;">
          <div class="sch-badges" style="margin-bottom:6px;">
            <span class="badge badge-${esc(res.type || "private")}">${esc(typeLabel(res.type || "private"))}</span>
            <span class="badge badge-web">${esc(res.source || "Web Result")}</span>
          </div>
          <div class="web-result-domain">${esc(res.domain || url)}</div>
          <a class="web-result-title" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(res.title)} ↗</a>
          <p class="web-result-snippet">${esc(res.snippet || "Open the link to review official eligibility guidelines and current deadlines.")}</p>
        </div>
        <button
          class="bookmark-btn ${saved ? "saved" : ""}"
          type="button"
          data-action="toggle-bookmark"
          data-kind="web"
          data-key="${esc(url)}"
          data-title="${esc(res.title)}"
          data-provider="${esc(res.domain || "Web")}"
          data-url="${esc(url)}"
          data-type="${esc(res.type || "private")}"
          data-award="See website"
          data-deadline="Verify on website"
          title="${saved ? "Remove bookmark" : "Save web result"}"
        >${bookmarkIcon(saved)}</button>
      </article>
    `;
  }

  function showToast(message) {
    const root = document.getElementById("toast-root");
    if (!root) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s ease";
      setTimeout(() => el.remove(), 220);
    }, 2800);
  }

  function openModal(html, sizeClass = "") {
    const root = document.getElementById("modal-root");
    if (!root) return;
    root.innerHTML = `<div class="modal-panel ${esc(sizeClass)}" role="dialog" aria-modal="true">${html}</div>`;
    root.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeModal() {
    const root = document.getElementById("modal-root");
    if (!root) return;
    root.hidden = true;
    root.innerHTML = "";
    document.body.style.overflow = "";
  }

  function scholarshipTable(items, showMatch = true) {
    return `
      <div class="table-card">
        <div class="table-scroll">
          <table class="db-table">
            <thead>
              <tr>
                <th style="width:36px;">Cmp</th>
                <th>Scholarship / Provider</th>
                <th>Category</th>
                <th>Award</th>
                <th>Start Date</th>
                <th>Official Last Date</th>
                <th>Status</th>
                ${showMatch ? "<th>Match</th>" : ""}
                <th style="text-align:right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${items.map((s) => {
                const ds = s.deadline_status || { code: "check", label: "Check Site" };
                const url = safeUrl(s.official_url);
                return `
                  <tr>
                    <td><input type="checkbox" data-action="toggle-compare" data-sch-id="${esc(s.id)}" ${isCompared(s.id) ? "checked" : ""} aria-label="Compare ${esc(s.title)}" /></td>
                    <td>
                      <strong style="display:block;">${esc(s.title)}</strong>
                      <span style="font-size:0.75rem;color:var(--text-muted);">${esc(s.provider)}</span>
                    </td>
                    <td><span class="badge badge-${esc(s.type)}">${esc(typeLabel(s.type))}</span></td>
                    <td style="font-weight:600;max-width:190px;">${esc(s.award_amount)}</td>
                    <td style="color:var(--text-muted);white-space:nowrap;">${esc(s.apply_start_date || "Check")}</td>
                    <td style="font-weight:700;white-space:nowrap;">${esc(s.apply_end_date || s.deadline_window)}</td>
                    <td><span class="deadline-badge ${esc(ds.code)}">${esc(ds.label)}</span></td>
                    ${showMatch ? `<td><strong>${typeof s.match_score === "number" ? s.match_score + "%" : "—"}</strong></td>` : ""}
                    <td style="text-align:right;white-space:nowrap;">
                      <button class="btn btn-outline btn-sm" type="button" data-action="view-details" data-sch-id="${esc(s.id)}">Details</button>
                      <a class="btn btn-primary btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Apply ↗</a>
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  window.SFComponents = {
    esc,
    safeUrl,
    typeLabel,
    statusLabel,
    statusIcon,
    bookmarkIcon,
    isBookmarked,
    isCompared,
    scholarshipCard,
    scholarshipTable,
    portalCard,
    googlePackCard,
    webResultCard,
    showToast,
    openModal,
    closeModal,
  };
})();
