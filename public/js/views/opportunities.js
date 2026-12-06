import {
  esc, icon, num, csvEscape, downloadFile,
} from "../format.js";
import {
  state, allTenders, defaultMinFit, resolvedMinFit, filteredTenders,
  facetCounts, activeFilterCount, resetFilters,
} from "../state.js";
import { tenderCard, emptyState } from "../components/card.js";

function fitRange() {
  const value = resolvedMinFit();
  const isDefault = value === defaultMinFit();
  return `
    <div class="range-row">
      <input type="range" id="fit-range" min="0" max="90" step="5" value="${value}"
        aria-label="Minimum consulting fit score" />
      <b id="fit-value">${value}</b>
    </div>
    <p class="filter-hint">${isDefault ? `Default threshold is ${defaultMinFit()}. Lower it to widen the net.` : "Custom threshold — includes lower-fit notices."}</p>`;
}

function switchRow(key, checked, label) {
  return `
    <label class="switch-row">
      <input type="checkbox" data-filter="${key}" ${checked ? "checked" : ""} />
      <span class="switch"></span>
      <span>${label}</span>
    </label>`;
}

function countryGroup() {
  const counts = facetCounts("country");
  const selected = state.filters.countries;
  const countries = (state.boot?.countries || [])
    .map((c) => ({ ...c, count: counts.get(c.code) || 0 }))
    .filter((c) => c.count > 0 || selected.has(c.code))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return `
    <div class="filter-group">
      <div class="filter-label">Country <em>${countries.length} with matches</em></div>
      <div class="filter-scroll">
        ${countries.length
          ? countries.map((c) => `
              <label class="check-row ${selected.has(c.code) ? "strong" : ""}">
                <input type="checkbox" data-country="${esc(c.code)}" ${selected.has(c.code) ? "checked" : ""} />
                <span>${esc(c.name)}</span>
                <span class="cnt">${num(c.count)}</span>
              </label>`).join("")
          : `<p class="faint" style="font-size:11px">No countries match the current filters.</p>`}
      </div>
    </div>`;
}

function categoryGroup() {
  const counts = facetCounts("category");
  const selected = state.filters.categories;
  const categories = (state.boot?.categories || [])
    .map((c) => ({ ...c, count: counts.get(c.id) || 0 }))
    .filter((c) => c.count > 0 || selected.has(c.id))
    .sort((a, b) => b.count - a.count);

  return `
    <div class="filter-group">
      <div class="filter-label">Scope category</div>
      <div class="filter-scroll">
        ${categories.length
          ? categories.map((c) => `
              <label class="check-row ${selected.has(c.id) ? "strong" : ""}">
                <input type="checkbox" data-category="${esc(c.id)}" ${selected.has(c.id) ? "checked" : ""} />
                <span>${esc(c.label)}</span>
                <span class="cnt">${num(c.count)}</span>
              </label>`).join("")
          : `<p class="faint" style="font-size:11px">No categories match the current filters.</p>`}
      </div>
    </div>`;
}

function sourceGroup() {
  const sources = state.boot?.liveSources || [];
  const selected = state.filters.sources;
  return `
    <div class="filter-group">
      <div class="filter-label">Source</div>
      <div class="chip-filters">
        ${sources.map((s) => `
          <button class="chip-filter ${selected.has(s.id) ? "on" : ""}" data-source="${esc(s.id)}">
            ${esc(s.name)}
          </button>`).join("")}
      </div>
    </div>`;
}

function regionGroup() {
  const REGIONS = ["GCC", "Levant", "North Africa", "Africa", "Other MENA"];
  const selected = state.filters.regions;
  return `
    <div class="filter-group">
      <div class="filter-label">Region</div>
      <div class="chip-filters">
        ${REGIONS.map((r) => {
          const count = [...allTenders()].filter((t) => t.region === r).length;
          return `
            <button class="chip-filter ${selected.has(r) ? "on" : ""}" data-region="${esc(r)}">
              ${esc(r)} <span class="cnt">${num(count)}</span>
            </button>`;
        }).join("")}
      </div>
    </div>`;
}

function deadlineGroup() {
  const current = state.filters.deadline;
  const options = [
    ["open", "Open now"],
    ["7", "≤ 7 days"],
    ["30", "≤ 30 days"],
    ["all", "Include closed"],
  ];
  return `
    <div class="filter-group">
      <div class="filter-label">Deadline</div>
      <div class="chip-filters">
        ${options.map(([value, label]) => `
          <button class="chip-filter ${current === value ? "on" : ""}" data-deadline="${value}">${label}</button>
        `).join("")}
      </div>
    </div>`;
}

function tenderTypeGroup() {
  const selected = state.filters.tenderTypes;
  const types = [...new Set(allTenders().map((t) => t.tenderType).filter(Boolean))]
    .sort()
    .map((t) => ({ id: t, count: allTenders().filter((x) => x.tenderType === t).length }));
  if (!types.length) return "";
  return `
    <div class="filter-group">
      <div class="filter-label">Tender type</div>
      <div class="filter-scroll">
        ${types.map((t) => `
          <label class="check-row ${selected.has(t.id) ? "strong" : ""}">
            <input type="checkbox" data-tendertype="${esc(t.id)}" ${selected.has(t.id) ? "checked" : ""} />
            <span>${esc(t.id)}</span>
            <span class="cnt">${num(t.count)}</span>
          </label>`).join("")}
      </div>
    </div>`;
}

function currencyGroup() {
  const selected = state.filters.currencies;
  const currencies = [...new Set(allTenders().map((t) => t.currency).filter(Boolean))]
    .sort()
    .map((c) => ({ id: c, count: allTenders().filter((x) => x.currency === c).length }));
  if (!currencies.length) return "";
  return `
    <div class="filter-group">
      <div class="filter-label">Currency</div>
      <div class="chip-filters">
        ${currencies.map((c) => `
          <button class="chip-filter ${selected.has(c.id) ? "on" : ""}" data-currency="${esc(c.id)}">
            ${esc(c.id)} <span class="cnt">${num(c.count)}</span>
          </button>`).join("")}
      </div>
    </div>`;
}

function budgetGroup() {
  const checked = state.filters.hasBudget;
  const withBudget = allTenders().filter((t) => t.budget && Number(t.budget) > 0).length;
  return `
    <div class="filter-group">
      <div class="filter-label">Budget</div>
      ${switchRow("hasBudget", checked, `Has estimated value (${num(withBudget)} notices)`)}
    </div>`;
}

function sectorGroup() {
  const counts = facetCounts("sector");
  const selected = state.filters.sectors;
  const sectors = [...counts.entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  if (!sectors.length) return "";
  return `
    <div class="filter-group">
      <div class="filter-label">Project sector</div>
      <div class="filter-scroll">
        ${sectors.map((s) => `
          <label class="check-row ${selected.has(s.id) ? "strong" : ""}">
            <input type="checkbox" data-sector="${esc(s.id)}" ${selected.has(s.id) ? "checked" : ""} />
            <span>${esc(s.id)}</span>
            <span class="cnt">${num(s.count)}</span>
          </label>`).join("")}
      </div>
    </div>`;
}

function publishedGroup() {
  const current = state.filters.publishedWithin;
  const options = [
    ["any", "Published anytime"],
    ["7", "Published ≤ 7 days"],
    ["30", "Published ≤ 30 days"],
    ["90", "Published ≤ 90 days"],
  ];
  return `
    <div class="filter-group">
      <div class="filter-label">Published within</div>
      <div class="chip-filters">
        ${options.map(([value, label]) => `
          <button class="chip-filter ${current === value ? "on" : ""}" data-published="${value}">${label}</button>
        `).join("")}
      </div>
    </div>`;
}

function filtersPanel() {
  const count = activeFilterCount();
  return `
    <aside class="filters-panel ${state.filtersOpen ? "open" : ""}" id="filters-panel">
      <div class="filters-head">
        <h3>Filters ${count ? `<span class="gold">· ${count}</span>` : ""}</h3>
        <button class="filters-reset" data-action="reset-filters">Reset</button>
      </div>
      <div class="filter-group">
        <div class="filter-label">Consulting fit <em>minimum</em></div>
        ${fitRange()}
        ${switchRow("newOnly", state.filters.newOnly, "New in the last 7 days")}
        ${switchRow("starredOnly", state.filters.starredOnly, `Shortlisted only (${state.starred.size})`)}
      </div>
      ${deadlineGroup()}
      ${publishedGroup()}
      ${budgetGroup()}
      ${sourceGroup()}
      ${regionGroup()}
      ${tenderTypeGroup()}
      ${currencyGroup()}
      ${sectorGroup()}
      ${countryGroup()}
      ${categoryGroup()}
    </aside>`;
}

function activeChips() {
  const chips = [];
  const add = (key, label) => chips.push(
    `<span class="active-chip">${esc(label)}<button data-remove="${esc(key)}" aria-label="Remove ${esc(label)}">${icon("close")}</button></span>`
  );

  for (const code of state.filters.countries) {
    const country = state.boot?.countries?.find((c) => c.code === code);
    add(`country:${code}`, country?.name || code);
  }
  for (const cat of state.filters.categories) add(`category:${cat}`, cat);
  for (const source of state.filters.sources) {
    const s = state.boot?.liveSources?.find((x) => x.id === source);
    add(`source:${source}`, s?.name || source);
  }
  for (const region of state.filters.regions) add(`region:${region}`, `Region: ${region}`);
  for (const type of state.filters.tenderTypes) add(`type:${type}`, `Type: ${type}`);
  for (const cur of state.filters.currencies) add(`currency:${cur}`, `Currency: ${cur}`);
  for (const sector of state.filters.sectors) add(`sector:${sector}`, `Sector: ${sector}`);
  if (state.filters.minFit !== null && state.filters.minFit !== defaultMinFit()) {
    add("fit", `Fit ≥ ${state.filters.minFit}`);
  }
  if (state.filters.deadline !== "open") {
    const labels = { 7: "Closing ≤ 7 days", 30: "Closing ≤ 30 days", all: "Including closed" };
    add("deadline", labels[state.filters.deadline] || state.filters.deadline);
  }
  if (state.filters.publishedWithin !== "any") {
    const labels = { 7: "Published ≤ 7 days", 30: "Published ≤ 30 days", 90: "Published ≤ 90 days" };
    add("published", labels[state.filters.publishedWithin] || state.filters.publishedWithin);
  }
  if (state.filters.hasBudget) add("budget", "Has budget");
  if (state.filters.newOnly) add("new", "New this week");
  if (state.filters.starredOnly) add("starred", "Shortlisted only");
  if (state.search) add("query", `“${state.search}”`);

  return chips.length ? `<div class="active-chips">${chips.join("")}</div>` : "";
}

function sortSelect() {
  const options = [
    ["fit", "Best fit"],
    ["deadline", "Deadline (soonest)"],
    ["daysLeft", "Days left (soonest)"],
    ["newest", "Newest first"],
    ["value", "Highest budget"],
    ["title", "Title A–Z"],
    ["country", "Country A–Z"],
    ["client", "Client A–Z"],
  ];
  return `
    <select class="select" id="sort-select" aria-label="Sort opportunities">
      ${options.map(([value, label]) => `<option value="${value}" ${state.filters.sort === value ? "selected" : ""}>${label}</option>`).join("")}
    </select>`;
}

export function exportCsv() {
  const items = filteredTenders();
  const header = [
    "Title", "Client", "Country", "Category", "Sector", "Fit score", "Fit label",
    "Deadline", "Days left", "Published", "Source", "Reference", "Budget", "Estimated value", "Currency", "URL", "Summary",
    "Contact name", "Contact title", "Contact organization", "Contact email", "Contact phone",
    "Contract type", "Procurement method", "Procurement stage", "Contract duration", "Contract start", "Contract end",
    "Tender bond", "Performance bond", "Guarantee", "Submission method", "Submission address", "Opening address",
    "Site visit", "Pre-bid conference", "Pre-bid deadline", "Eligibility", "Lot", "Project", "Project ID",
    "Funding agency", "Location", "Scope",
  ];
  const c = (t) => t.contact || {};
  const rows = items.map((t) => [
    t.title, t.client, t.country, t.category, t.sector, t.relevance, t.fitLabel,
    t.deadline || "", t.daysLeft ?? "", t.publishedAt || "", t.sourceLabel || t.source,
    t.ref, t.budget ?? "", t.estimatedValue ?? t.budget ?? "", t.currency || "", t.url || "", t.summary || "",
    c(t).name || "", c(t).title || "", c(t).organization || "", c(t).email || "", c(t).phone || "",
    t.contractType || "", t.procurementMethod || t.tenderType || "", t.procurementStage || "", t.contractDuration || t.detail?.contractDuration || "",
    t.contractStartDate || t.startDate || "", t.contractEndDate || t.endDate || "",
    t.bidBond || "", t.performanceBond || "", t.guarantee || t.detail?.guarantee || "",
    t.submissionMethod || t.detail?.submissionMethod || "", t.submissionAddress || "", t.openingAddress || "",
    t.siteVisitAt || t.siteVisitAddress || "", t.preBidConference || "", t.preBidDeadline || "",
    t.eligibility || "", t.lot || "", t.projectName || t.project?.name || "", t.projectId || t.project?.id || "",
    t.fundingAgency || "", t.location || [t.city, t.region, t.country].filter(Boolean).join(", ") || "", t.scope || t.description || "",
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n");
  const stamp = new Date().toISOString().slice(0, 10);
  downloadFile(`bidradar-opportunities-${stamp}.csv`, csv);
}

export function opportunitiesView() {
  const items = filteredTenders();
  const shown = items.slice(0, state.visible);
  const hasAny = allTenders().length > 0;
  const syncing = state.syncing;

  const banner = syncing
    ? `<div class="sync-banner">
        <span class="spinner"></span>
        <b>Sync in progress.</b>
        <span data-sync-message>${esc(state.status?.progress?.message || "Reading feeds…")}</span>
        <span class="pct" data-sync-pct>${state.status?.progress?.pct ? `${state.status.progress.pct}%` : ""}</span>
      </div>`
    : "";

  const empty = !hasAny
    ? emptyState({
        title: syncing ? "First sync is running" : "No tenders cached yet",
        body: syncing
          ? "BidRadar is reading Etimad, the World Bank and UNDP. Results appear as soon as the first provider finishes."
          : "Run the first sync to pull open notices from Etimad, the World Bank and UNDP. This can take a few minutes.",
        action: syncing
          ? `<button class="btn" disabled>${icon("refresh", "icon spin-target syncing")} Sync running…</button>`
          : `<button class="btn btn-primary" data-action="refresh">${icon("refresh")} Start sync</button>`,
      })
    : emptyState({
        title: "Nothing matches these filters",
        body: "Try lowering the fit threshold, widening the deadline window, or clearing country and category selections.",
        action: `<button class="btn" data-action="reset-filters">Clear all filters</button>`,
      });

  return `
    <div class="opps">
      ${filtersPanel()}
      <div class="results">
        <div class="results-head">
          <div class="results-count">
            <b>${num(items.length)}</b> ${items.length === 1 ? "opportunity" : "opportunities"}
            ${state.search ? `<span class="faint">for “${esc(state.search)}”</span>` : ""}
          </div>
          <div class="results-controls">
            <button class="btn btn-sm filter-mobile" data-action="toggle-filters">${icon("filter")} Filters</button>
            ${sortSelect()}
            <button class="btn btn-sm" data-action="export-csv" ${items.length ? "" : "disabled"}>${icon("download")} CSV</button>
          </div>
        </div>
        ${activeChips()}
        ${banner}
        ${items.length
          ? `<div class="card-list">${shown.map(tenderCard).join("")}</div>
             ${shown.length < items.length
               ? `<button class="btn load-more" data-action="load-more">Load ${Math.min(24, items.length - shown.length)} more ${icon("chevron")}</button>`
               : ""}`
          : empty}
      </div>
    </div>`;
}
