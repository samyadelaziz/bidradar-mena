import {
  esc, icon, num, fmtDate, fmtShortDate, fitClass, fitLabel, shortCountry,
} from "../format.js";
import {
  state, allProjects, filteredProjects, projectFacetCounts,
  projectActiveFilterCount, resetProjectFilters,
  PROJECT_PAGE_STEP,
} from "../state.js";
import { emptyState } from "../components/card.js";

const REGIONS = ["GCC", "Levant", "North Africa", "Africa", "Other MENA"];

function compactMoney(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
  return `$${n.toLocaleString("en-US")}`;
}

function yearOf(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : String(d.getUTCFullYear());
}

function switchRow(checked) {
  return `
    <label class="switch-row">
      <input type="checkbox" data-project-engineering ${checked ? "checked" : ""} />
      <span class="switch"></span>
      <span>Consulting-relevant only</span>
    </label>`;
}

function regionGroup() {
  const selected = state.projectFilters.regions;
  const counts = projectFacetCounts("region");
  return `
    <div class="filter-group">
      <div class="filter-label">Region</div>
      <div class="chip-filters">
        ${REGIONS.map((region) => `
          <button class="chip-filter ${selected.has(region) ? "on" : ""}" data-project-region="${esc(region)}">
            ${esc(region)} <span class="cnt">${num(counts.get(region) || 0)}</span>
          </button>`).join("")}
      </div>
    </div>`;
}

function sectorGroup() {
  const selected = state.projectFilters.sectors;
  const counts = projectFacetCounts("sector");
  const sectors = [...counts.entries()]
    .map(([id, count]) => ({ id, count }))
    .filter((s) => s.id && s.id !== "General")
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  if (!sectors.length) return "";
  return `
    <div class="filter-group">
      <div class="filter-label">Sector</div>
      <div class="filter-scroll">
        ${sectors.map((s) => `
          <label class="check-row ${selected.has(s.id) ? "strong" : ""}">
            <input type="checkbox" data-project-sector="${esc(s.id)}" ${selected.has(s.id) ? "checked" : ""} />
            <span>${esc(s.id)}</span>
            <span class="cnt">${num(s.count)}</span>
          </label>`).join("")}
      </div>
    </div>`;
}

function countryGroup() {
  const selected = state.projectFilters.countries;
  const counts = projectFacetCounts("country");
  const countries = (state.boot?.countries || [])
    .map((c) => ({ ...c, count: counts.get(c.code) || 0 }))
    .filter((c) => c.count > 0 || selected.has(c.code))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  if (!countries.length) return "";
  return `
    <div class="filter-group">
      <div class="filter-label">Country <em>${countries.length} with projects</em></div>
      <div class="filter-scroll">
        ${countries.map((c) => `
          <label class="check-row ${selected.has(c.code) ? "strong" : ""}">
            <input type="checkbox" data-project-country="${esc(c.code)}" ${selected.has(c.code) ? "checked" : ""} />
            <span>${esc(c.name)}</span>
            <span class="cnt">${num(c.count)}</span>
          </label>`).join("")}
      </div>
    </div>`;
}

function filtersPanel() {
  const count = projectActiveFilterCount();
  return `
    <aside class="filters-panel ${state.filtersOpen ? "open" : ""}" id="filters-panel">
      <div class="filters-head">
        <h3>Filters ${count ? `<span class="gold">· ${count}</span>` : ""}</h3>
        <button class="filters-reset" data-action="reset-project-filters">Reset</button>
      </div>
      <div class="filter-group">
        <div class="filter-label">Consulting relevance</div>
        ${switchRow(state.projectFilters.engineeringOnly)}
        <p class="filter-hint">Projects scored the way tenders are: design, supervision, studies, project management.</p>
      </div>
      ${regionGroup()}
      ${sectorGroup()}
      ${countryGroup()}
    </aside>`;
}

function activeChips() {
  const f = state.projectFilters;
  const chips = [];
  const add = (key, label) => chips.push(
    `<span class="active-chip">${esc(label)}<button data-project-remove="${esc(key)}" aria-label="Remove ${esc(label)}">${icon("close")}</button></span>`
  );
  for (const region of f.regions) add(`region:${region}`, `Region: ${region}`);
  for (const sector of f.sectors) add(`sector:${sector}`, `Sector: ${sector}`);
  for (const code of f.countries) {
    const country = state.boot?.countries?.find((c) => c.code === code);
    add(`country:${code}`, country?.name || code);
  }
  if (f.engineeringOnly) add("engineering", "Consulting-relevant only");
  if (f.search) add("query", `“${f.search}”`);
  return chips.length ? `<div class="active-chips">${chips.join("")}</div>` : "";
}

function sortSelect() {
  const options = [
    ["newest", "Newest approvals"],
    ["value", "Largest commitment"],
    ["fit", "Best consulting fit"],
    ["closing", "Closing soonest"],
    ["country", "Country A–Z"],
    ["title", "Title A–Z"],
  ];
  return `
    <select class="select" id="project-sort" aria-label="Sort projects">
      ${options.map(([value, label]) => `<option value="${value}" ${state.projectFilters.sort === value ? "selected" : ""}>${label}</option>`).join("")}
    </select>`;
}

function projectFact(label, value) {
  if (!value) return "";
  return `<div class="project-fact"><span>${esc(label)}</span><b dir="auto">${value}</b></div>`;
}

function projectCard(project) {
  const approved = project.approvedAt;
  const day = approved ? new Date(approved).getUTCDate() : "";
  const month = approved ? fmtShortDate(approved).split(" ")[1] : "";
  const description = project.description || project.summary || "";
  const factRows = [
    projectFact("Country", `${esc(project.country)}${project.region ? ` · ${esc(project.region)}` : ""}`),
    projectFact("Sector", esc(project.sector || "General")),
    projectFact("Status", esc(project.status || "—")),
    projectFact("Approved", esc(fmtDate(project.approvedAt))),
    projectFact("Closing", project.closingAt ? esc(fmtDate(project.closingAt)) : ""),
    projectFact("Commitment", project.budget ? esc(compactMoney(project.budget)) + " USD" : ""),
    projectFact("Borrower", esc(project.borrower || "")),
    projectFact("Implementing agency", esc(project.implementingAgency || "")),
    projectFact("Financing", esc(project.financing || "")),
    projectFact("Project ID", `<span class="num">${esc(project.projectId || "")}</span>`),
  ].filter(Boolean).join("");

  const fitChip = `<span class="chip fit-chip ${fitClass(project.relevance || 0)}">${esc(fitLabel(project.relevance || 0))} · ${num(project.relevance || 0)}</span>`;

  return `
    <details class="project-card" name="project-detail">
      <summary class="project-summary">
        <div class="project-date">
          <b>${esc(day)}</b>
          <span>${esc(month)}</span>
          <small>${esc(yearOf(approved))}</small>
        </div>
        <div class="project-main">
          <div class="project-badges">
            <span class="country-badge">${esc(shortCountry(project.countryCode))}</span>
            ${project.sector && project.sector !== "General" ? `<span class="chip gold">${esc(project.sector)}</span>` : ""}
            ${project.status ? `<span class="chip">${esc(project.status)}</span>` : ""}
            ${fitChip}
          </div>
          <h3 class="project-title" dir="auto">${esc(project.title)}</h3>
          <div class="project-sub">
            ${icon("building")}<span dir="auto">${esc(project.implementingAgency || project.borrower || project.country)}</span>
            <span class="faint">·</span>
            <span>${esc(project.country)}</span>
          </div>
          ${project.summary ? `<p class="project-blurb" dir="auto">${esc(project.summary)}</p>` : ""}
        </div>
        <div class="project-side">
          <span class="project-amount">${project.budget ? `US${esc(compactMoney(project.budget))}` : "—"}</span>
          <span class="project-more">${icon("chevron")}</span>
        </div>
      </summary>
      <div class="project-detail">
        <div class="project-facts">${factRows}</div>
        ${description ? `
          <div class="project-scope">
            <h4>Project objective &amp; scope</h4>
            <p dir="auto">${esc(description)}</p>
          </div>` : ""}
        <div class="project-links">
          ${project.url ? `<a class="btn btn-primary btn-sm" href="${esc(project.url)}" target="_blank" rel="noopener">${icon("external")} Official project page</a>` : ""}
          <span class="faint">Source: ${esc(project.sourceLabel || "World Bank")}${project.projectId ? ` · ${esc(project.projectId)}` : ""}</span>
        </div>
      </div>
    </details>`;
}

function hero(stats) {
  const total = stats.total || 0;
  return `
    <section class="panel panel-pad projects-hero">
      <div>
        <span class="eyebrow gold">${icon("bolt")} New projects · World Bank pipeline</span>
        <h2><em>${num(total)}</em> newly approved projects<br>across ${num(stats.countries || 0)} countries.</h2>
        <p>Recently approved World Bank–financed projects in the Middle East, North Africa and Africa — the investments behind tomorrow's design, supervision and feasibility contracts. Expand any project for the full brief, borrower, implementing agency and official page.</p>
        <div class="hero-meta">
          <span><b>${stats.funding ? `US$${compactMoney(stats.funding).replace("$", "")}` : "—"}</b> total commitments</span>
          <span><b>${num(stats.withBudget || 0)}</b> with a stated amount</span>
          <span><b>${esc(stats.newest ? fmtDate(stats.newest) : "—")}</b> latest approval</span>
        </div>
        ${state.boot?.projectSource ? `
          <p class="project-source-line">
            Source: <a href="${esc(state.boot.projectSource.portal)}" target="_blank" rel="noopener">${esc(state.boot.projectSource.name)}</a>
            · read from the public World Bank projects API on every sync.
          </p>` : ""}
      </div>
      <div class="projects-hero-mark" aria-hidden="true">
        ${icon("building", "icon hero-building")}
        <span>Project<br>pipeline</span>
      </div>
    </section>`;
}

export function projectsView() {
  const projects = allProjects();
  const stats = state.boot?.projectStats || {};
  const items = filteredProjects();
  const shown = items.slice(0, state.projectFilters.visible);
  const syncing = state.syncing;

  if (!projects.length) {
    return `
      <div class="projects">
        ${hero(stats)}
        ${emptyState({
          title: syncing ? "Loading the project pipeline" : "No projects cached yet",
          body: syncing
            ? "BidRadar is reading the World Bank project API. Newly approved projects appear as soon as the sync finishes."
            : "Run a refresh to pull newly approved World Bank projects across MENA and Africa.",
          action: syncing
            ? `<button class="btn" disabled>${icon("refresh", "icon spin-target syncing")} Sync running…</button>`
            : `<button class="btn btn-primary" data-action="refresh">${icon("refresh")} Refresh feed</button>`,
        })}
      </div>`;
  }

  const empty = emptyState({
    title: "No projects match these filters",
    body: "Clear the region, sector or country selections, or turn off consulting-relevance filtering.",
    action: `<button class="btn" data-action="reset-project-filters">Clear all filters</button>`,
  });

  return `
    <div class="projects">
      ${hero(stats)}
      <div class="opps">
        ${filtersPanel()}
        <div class="results">
          <div class="results-head">
            <div class="results-count">
              <b>${num(items.length)}</b> ${items.length === 1 ? "project" : "projects"}
              ${state.projectFilters.search ? `<span class="faint">for “${esc(state.projectFilters.search)}”</span>` : ""}
            </div>
            <div class="results-controls">
              <button class="btn btn-sm filter-mobile" data-action="toggle-filters">${icon("filter")} Filters</button>
              ${sortSelect()}
            </div>
          </div>
          <div class="project-search-row">
            <div class="searchbox project-searchbox" role="search">
              ${icon("search")}
              <input id="project-search" type="search" value="${esc(state.projectFilters.search)}"
                placeholder="Search projects, agencies, sectors…" autocomplete="off" aria-label="Search projects" />
            </div>
          </div>
          ${activeChips()}
          ${items.length
            ? `<div class="project-list">${shown.map(projectCard).join("")}</div>
               ${shown.length < items.length
                 ? `<button class="btn load-more" data-action="projects-load-more">Load ${Math.min(PROJECT_PAGE_STEP, items.length - shown.length)} more ${icon("chevron")}</button>`
                 : ""}`
            : empty}
        </div>
      </div>
    </div>`;
}
