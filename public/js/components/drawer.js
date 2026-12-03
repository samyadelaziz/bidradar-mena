import { api } from "../api.js";
import {
  esc, icon, safeUrl, fitRing, fitLabel, deadlineLabel,
  fmtDate, money, relTime, shortCountry, truncate,
} from "../format.js";
import { state, tenderById, pipelineFor, setPipelineEntry, toggleStar } from "../state.js";

const STATUSES = [
  { id: "watching", label: "Watching", icon: "eye" },
  { id: "preparing", label: "Preparing", icon: "pen" },
  { id: "submitted", label: "Submitted", icon: "send" },
  { id: "won", label: "Won", icon: "trophy" },
  { id: "lost", label: "Lost", icon: "x-circle" },
];

let root = null;
let current = null;
let loading = false;
let loadError = "";
let listenersBound = false;

function statusPills(entry) {
  return STATUSES.map((status) => {
    const on = entry?.status === status.id ? "on" : "";
    return `<button class="status-pill ${status.id} ${on}" data-status="${status.id}">
      ${icon(status.icon)} ${status.label}
    </button>`;
  }).join("");
}

function facts(tender) {
  const rows = [];
  const push = (label, value, cls = "") => {
    if (value === null || value === undefined || value === "") return;
    rows.push(`<div class="fact"><span>${esc(label)}</span><b class="${cls}" dir="auto">${value}</b></div>`);
  };

  push("Client", esc(tender.client || "—"));
  push("Reference", esc(tender.ref || "—"), "num");
  const place = [tender.country, tender.region, tender.city].filter(Boolean).join(" · ");
  push("Location", esc(place || "—"));
  push("Sector", esc(tender.sector || "General"));
  push("Category", esc(tender.category || "—"));
  push("Tender type", esc(tender.tenderType || "—"));
  push("Published", esc(fmtDate(tender.publishedAt)), "num");
  push("Deadline", `${esc(fmtDate(tender.deadline))}<br><span class="faint">${esc(deadlineLabel(tender.daysLeft))}</span>`, "num");
  if (tender.openingAt) push("Offers opening", esc(fmtDate(tender.openingAt)), "num");
  if (tender.budget || tender.estimatedValue) push("Estimated budget", esc(money(tender.budget || tender.estimatedValue, tender.currency)), "num");

  const fees = tender.fees || {};
  const feeParts = [];
  if (Number(fees.documents) > 0) feeParts.push(`Documents ${money(fees.documents, tender.currency)}`);
  if (Number(fees.financial) > 0) feeParts.push(`Financial ${money(fees.financial, tender.currency)}`);
  if (Number(fees.purchase) > 0) feeParts.push(`Purchase ${money(fees.purchase, tender.currency)}`);
  if (Number(fees.invitation) > 0) feeParts.push(`Invitation ${money(fees.invitation, tender.currency)}`);
  if (feeParts.length) push("Fees", esc(feeParts.join(" · ")));


  const detail = tender.detail || {};
  if (detail.contractDuration) push("Contract duration", esc(detail.contractDuration));
  if (detail.guarantee) push("Final guarantee", esc(detail.guarantee));
  if (detail.initialGuarantee) push("Initial guarantee", esc(detail.initialGuarantee));
  if (detail.submissionMethod) push("Submission", esc(detail.submissionMethod));
  if (detail.classification) push("Classification", esc(detail.classification));
  if (tender.deadlineHijri) push("Hijri deadline", esc(tender.deadlineHijri), "num");

  /* Construction & engineering consulting fields */
  if (tender.contractDuration && !detail.contractDuration) push("Contract duration", esc(tender.contractDuration));
  if (tender.startDate || tender.contractStartDate) push("Contract start", esc(fmtDate(tender.startDate || tender.contractStartDate)), "num");
  if (tender.endDate || tender.contractEndDate) push("Contract end", esc(fmtDate(tender.endDate || tender.contractEndDate)), "num");
  if (tender.submissionMethod && !detail.submissionMethod) push("Submission", esc(tender.submissionMethod));
  if (tender.submissionAddress) push("Submission address", esc(tender.submissionAddress));
  if (tender.openingAddress) push("Opening address", esc(tender.openingAddress));
  if (tender.bidBond) push("Tender bond", esc(String(tender.bidBond)));
  if (tender.bidBondAmount) push("Bid bond amount", esc(String(tender.bidBondAmount)));
  if (tender.performanceBond) push("Performance bond", esc(String(tender.performanceBond)));
  if (tender.guarantee && !detail.guarantee) push("Guarantee", esc(String(tender.guarantee)));
  if (tender.initialGuarantee && !detail.initialGuarantee) push("Initial guarantee", esc(String(tender.initialGuarantee)));
  if (tender.warranty) push("Warranty", esc(String(tender.warranty)));
  if (tender.defectsLiabilityPeriod) push("Defects liability", esc(String(tender.defectsLiabilityPeriod)));
  if (tender.siteVisitRequired) push("Site visit", esc(String(tender.siteVisitRequired)));
  if (tender.siteVisitAt) push("Site visit date", esc(fmtDate(tender.siteVisitAt)), "num");
  if (tender.siteVisitAddress) push("Site visit address", esc(tender.siteVisitAddress));
  if (tender.preBidConference) push("Pre-bid conference", esc(String(tender.preBidConference)));
  if (tender.preBidDeadline) push("Pre-bid deadline", esc(fmtDate(tender.preBidDeadline)), "num");
  if (tender.preBidAddress) push("Pre-bid address", esc(tender.preBidAddress));
  if (tender.eligibility) push("Eligibility", esc(tender.eligibility));
  if (tender.lot) push("Lot", esc(String(tender.lot)));
  if (tender.numberOfLots) push("Number of lots", esc(String(tender.numberOfLots)));
  if (tender.contractType) push("Contract type", esc(tender.contractType));
  if (tender.procurementMethod) push("Procurement method", esc(tender.procurementMethod));
  if (tender.procurementStage) push("Procurement stage", esc(tender.procurementStage));
  if (tender.projectName || tender.project?.name) push("Project", esc(tender.projectName || tender.project.name));
  if (tender.projectId || tender.project?.id) push("Project ID", esc(String(tender.projectId || tender.project.id)));
  if (tender.fundingAgency) push("Funding agency", esc(tender.fundingAgency));
  if (tender.funding) push("Funding", esc(String(tender.funding)));
  if (tender.location) push("Execution location", esc(tender.location));
  if (tender.estimatedValue && !tender.budget) push("Estimated value", esc(money(tender.estimatedValue, tender.currency)), "num");


  if (!rows.length) return "";
  return `<div class="fact-grid">${rows.join("")}</div>`;
}

function timeline(tender) {
  const items = [];
  const today = Date.now();
  const add = (label, iso, stateClass = "") => {
    if (!iso) return;
    const t = new Date(iso).getTime();
    const cls = stateClass || (t < today ? "done" : "");
    items.push(`
      <div class="tl-item ${cls}">
        <span class="tl-dot"></span>
        <span class="tl-label">${esc(label)}</span>
        <span class="tl-date">${esc(fmtDate(iso))}</span>
      </div>`);
  };
  add("Notice published", tender.publishedAt);
  const deadlineNow = tender.daysLeft !== null && tender.daysLeft >= 0 && tender.daysLeft <= 7 ? "now" : "";
  add("Submission deadline", tender.deadline, deadlineNow);
  add("Offers opening", tender.openingAt);
  if (!items.length) return "";
  return `<div class="timeline">${items.join("")}</div>`;
}

function contacts(tender) {
  const c = tender.contact;
  if (!c) return "";
  const items = [];
  const add = (label, value, iconName, href = "") => {
    if (!value) return;
    const inner = href
      ? `<a href="${esc(href)}" ${href.startsWith("http") ? 'target="_blank" rel="noopener"' : ""}>${esc(value)}</a>`
      : esc(value);
    items.push(`
      <div class="contact-item">
        ${icon(iconName)}
        <div><span>${esc(label)}</span><b dir="auto">${inner}</b></div>
      </div>`);
  };
  add("Contact", c.name, "building");
  add("Job title", c.title, "pen");
  add("Organisation", c.organization, "building");
  add("Email", c.email, "mail", c.email ? `mailto:${c.email}` : "");
  add("Phone", c.phone, "phone", c.phone ? `tel:${String(c.phone).replace(/[^\d+]/g, "")}` : "");
  add("Address", c.address, "pin");
  if (!items.length) return "";
  return `<div class="contact-card">${items.join("")}</div>`;
}

function documents(tender) {
  const docs = tender.documents || [];
  if (!docs.length) return "";
  return `
    <div class="doc-list">
      ${docs.map((doc) => {
        const url = safeUrl(doc.url);
        return url
          ? `<a class="doc-link" href="${esc(url)}" target="_blank" rel="noopener">${icon("doc")}<span>${esc(doc.name || "Document")}</span>${icon("external")}</a>`
          : `<div class="doc-link">${icon("doc")}<span>${esc(doc.name || "Document")}</span></div>`;
      }).join("")}
    </div>`;
}

function pipelineBox(tender, entry) {
  return `
    <section class="drawer-section">
      <div class="drawer-section-head">
        ${icon("kanban")}
        <h3>Bid pipeline</h3>
        <span class="right">${entry ? `Updated ${esc(relTime(entry.updatedAt))}` : "Not tracked yet"}</span>
      </div>
      <div class="pipeline-box">
        <div class="status-pills">${statusPills(entry)}</div>
        <textarea class="notes-input" id="drawer-notes" maxlength="4000"
          placeholder="Capture your go/no-go reasoning, teaming partners, prequalification notes…">${esc(entry?.notes || "")}</textarea>
        <div class="pipeline-box-foot">
          <span class="faint">${entry ? `Saved ${esc(relTime(entry.updatedAt))}` : "Pick a stage to start tracking"}</span>
          <button class="btn btn-primary btn-sm" data-action="save-notes">Save</button>
        </div>
      </div>
    </section>`;
}

function body(tender) {
  const url = safeUrl(tender.url);
  const desc = tender.description || tender.summary || "";
  const long = desc.length > 420;
  const entry = pipelineFor(tender.id);
  const starred = state.starred.has(tender.id);

  return `
    <div class="drawer-body">
      <div class="fit-panel">
        ${fitRing(tender.relevance, "")}
        <div class="fit-copy">
          <strong>${esc(fitLabel(tender.relevance || 0))} for consulting engineering</strong>
          <p>${esc(truncate((tender.fitReasons || []).join(" · ") || "Scored against design, supervision, studies and project-management scope.", 180))}</p>
          <div class="fit-reasons">
            ${(tender.fitReasons || []).slice(0, 4).map((r) => `<span class="chip">${esc(r)}</span>`).join("")}
          </div>
        </div>
      </div>

      ${loading ? `<div class="detail-loading"><span class="spinner"></span> Loading full notice details from the source…</div>` : ""}
      ${loadError ? `<div class="source-error">Could not load extra details: ${esc(loadError)}</div>` : ""}

      ${facts(tender)}

      <section class="drawer-section">
        <div class="drawer-section-head">
          ${icon("doc")}
          <h3>Scope &amp; description</h3>
          <span class="right">${desc ? `${desc.length} chars` : "Not published"}</span>
        </div>
        ${desc
          ? `<p class="desc-text ${long ? "desc-clamp" : ""}" id="drawer-desc" dir="auto">${esc(desc)}</p>
             ${long ? `<button class="desc-toggle" data-action="toggle-desc">Show full description</button>` : ""}`
          : `<p class="desc-empty">The source does not publish a scope description for this notice. Open the official notice for the full documents.</p>`}
      </section>

      ${timeline(tender) ? `
        <section class="drawer-section">
          <div class="drawer-section-head">${icon("clock")}<h3>Key dates</h3></div>
          ${timeline(tender)}
        </section>` : ""}

      ${contacts(tender) ? `
        <section class="drawer-section">
          <div class="drawer-section-head">${icon("mail")}<h3>Contact</h3></div>
          ${contacts(tender)}
        </section>` : ""}

      ${documents(tender) ? `
        <section class="drawer-section">
          <div class="drawer-section-head">${icon("doc")}<h3>Documents</h3><span class="right">${(tender.documents || []).length}</span></div>
          ${documents(tender)}
        </section>` : ""}

      ${pipelineBox(tender, entry)}

      <p class="drawer-footnote">
        Source: ${esc(tender.sourceLabel || tender.source)}${tender.lastSeenAt ? ` · last checked ${esc(relTime(tender.lastSeenAt))}` : ""}.
        ${url ? "Always confirm deadlines, fees and eligibility on the official portal before submitting." : "No official link was provided by the source."}
      </p>
    </div>`;
}

function renderPreservingScroll() {
  const bodyEl = root?.querySelector(".drawer-body");
  const top = bodyEl?.scrollTop || 0;
  render();
  const next = root?.querySelector(".drawer-body");
  if (next) next.scrollTop = top;
}

function render() {
  if (!root) return;
  if (!current) {
    root.innerHTML = "";
    document.body.classList.remove("no-scroll");
    return;
  }
  const tender = current;
  const url = safeUrl(tender.url);
  const starred = state.starred.has(tender.id);

  root.innerHTML = `
    <div class="drawer-scrim" data-close="1"></div>
    <aside class="drawer" role="dialog" aria-modal="true" aria-label="Tender details">
      <header class="drawer-head">
        <div class="drawer-head-top">
          <span class="country-badge">${esc(shortCountry(tender.countryCode))}</span>
          ${tender.isNew ? `<span class="chip new">New</span>` : ""}
          <span class="chip">${esc(tender.sourceLabel || tender.source)}</span>
          <span class="chip gold">${esc(tender.category)}</span>
          <button class="drawer-close" data-close="1" aria-label="Close details">${icon("close")}</button>
        </div>
        <h2 class="drawer-title" dir="auto">${esc(tender.title)}</h2>
        <div class="drawer-client">
          ${icon("building")}
          <span dir="auto">${esc(tender.client || "Client not stated")}</span>
          ${tender.ref ? `<span class="faint">· ${esc(tender.ref)}</span>` : ""}
        </div>
        <div class="drawer-actions">
          ${url ? `<a class="btn btn-primary" href="${esc(url)}" target="_blank" rel="noopener">${icon("external")} Official notice</a>` : ""}
          <button class="btn" data-action="star">${icon("star")} ${starred ? "Shortlisted" : "Shortlist"}</button>
          <button class="btn btn-ghost" data-action="refresh-detail">${icon("refresh")} Refresh details</button>
        </div>
      </header>
      ${body(tender)}
    </aside>`;

  document.body.classList.add("no-scroll");
  const closeBtn = root.querySelector(".drawer-close");
  if (closeBtn) closeBtn.focus({ preventScroll: true });
}

async function loadDetail(id) {
  // Only show the loading block when the source may need a network round-trip.
  loading = !current?.detailAt;
  loadError = "";
  if (loading) render();
  try {
    const payload = await api.tender(id, { full: true });
    if (state.drawerId !== id) return;
    if (payload?.tender) current = payload.tender;
  } catch (error) {
    loadError = error.message || "Unknown error";
  } finally {
    if (state.drawerId === id) {
      loading = false;
      renderPreservingScroll();
    }
  }
}

export function openDrawer(id) {
  const tender = tenderById(id);
  if (!tender) return;
  state.drawerId = id;
  current = tender;
  loading = false;
  loadError = "";
  render();
  document.dispatchEvent(new CustomEvent("bidradar:drawer", { detail: { id } }));
  // List payloads omit the long description, so always hydrate from the API.
  loadDetail(id);
}

export function closeDrawer() {
  state.drawerId = null;
  current = null;
  loading = false;
  loadError = "";
  if (root) root.innerHTML = "";
  document.body.classList.remove("no-scroll");
  document.dispatchEvent(new CustomEvent("bidradar:drawer", { detail: { id: null } }));
}

export function drawerOpen() {
  return Boolean(state.drawerId);
}

async function savePipeline(status) {
  if (!current) return;
  const notes = root.querySelector("#drawer-notes")?.value || "";
  const existing = pipelineFor(current.id);
  const nextStatus = status || existing?.status || "watching";
  try {
    const { entry } = await api.setPipeline(current.id, { status: nextStatus, notes });
    setPipelineEntry(entry);
    toast("Pipeline updated", "ok");
    renderPreservingScroll();
    document.dispatchEvent(new CustomEvent("bidradar:pipeline"));
  } catch (error) {
    toast(error.message, "err");
  }
}

function toast(message, kind = "") {
  document.dispatchEvent(new CustomEvent("bidradar:toast", { detail: { message, kind } }));
}

function bindEvents() {
  if (listenersBound) return;
  root = document.getElementById("drawer-root");
  if (!root) return;
  listenersBound = true;

  root.addEventListener("click", async (event) => {
    const close = event.target.closest("[data-close]");
    if (close) {
      closeDrawer();
      return;
    }
    const actionEl = event.target.closest("[data-action]");
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    if (action === "star") {
      if (!current) return;
      const on = toggleStar(current.id);
      toast(on ? "Added to shortlist" : "Removed from shortlist", "ok");
      renderPreservingScroll();
      document.dispatchEvent(new CustomEvent("bidradar:star", { detail: { id: current.id } }));
      return;
    }
    if (action === "toggle-desc") {
      const desc = root.querySelector("#drawer-desc");
      if (desc) {
        const clamped = desc.classList.toggle("desc-clamp");
        actionEl.textContent = clamped ? "Show full description" : "Show less";
      }
      return;
    }
    if (action === "refresh-detail") {
      if (!current) return;
      actionEl.disabled = true;
      loading = true;
      renderPreservingScroll();
      try {
        const payload = await api.refreshTender(current.id);
        if (payload?.tender) current = payload.tender;
        loadError = "";
        toast("Details refreshed from source", "ok");
        document.dispatchEvent(new CustomEvent("bidradar:refresh-tender", { detail: { tender: current } }));
      } catch (error) {
        loadError = error.message;
        toast(error.message, "err");
      } finally {
        loading = false;
        renderPreservingScroll();
      }
      return;
    }
    if (action === "save-notes") {
      await savePipeline();
      return;
    }
  });

  root.addEventListener("click", async (event) => {
    const pill = event.target.closest("[data-status]");
    if (!pill) return;
    await savePipeline(pill.dataset.status);
  });
}

export function initDrawer() {
  bindEvents();
}
