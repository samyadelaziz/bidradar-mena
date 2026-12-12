/* Client-side state, filtering and derived selectors. */

const STAR_KEY = "bidradar.starred.v1";
const THEME_KEY = "bidradar.theme.v1";

/** How many project cards to render initially and per "load more" click. */
export const PROJECT_PAGE_SIZE = 60;
export const PROJECT_PAGE_STEP = 120;

function loadStarred() {
  try {
    const raw = JSON.parse(localStorage.getItem(STAR_KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function norm(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[\u064b-\u0652\u0670\u0640]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[’'`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const state = {
  boot: null,
  route: "dashboard",
  search: "",
  filters: {
    countries: new Set(),
    categories: new Set(),
    sources: new Set(),
    regions: new Set(),
    tenderTypes: new Set(),
    currencies: new Set(),
    sectors: new Set(),
    minFit: null,
    deadline: "open",
    publishedWithin: "any",
    hasBudget: false,
    newOnly: false,
    starredOnly: false,
    sort: "fit",
  },
  projectFilters: {
    search: "",
    regions: new Set(),
    countries: new Set(),
    sectors: new Set(),
    engineeringOnly: false,
    sort: "newest",
    visible: PROJECT_PAGE_SIZE,
  },
  visible: 24,
  filtersOpen: false,
  starred: loadStarred(),
  pipeline: [],
  drawerId: null,
  syncing: false,
  status: null,
  bootError: null,
};

export function theme() {
  return localStorage.getItem(THEME_KEY) || "dark";
}

export function setTheme(value) {
  localStorage.setItem(THEME_KEY, value);
}

export function allTenders() {
  return state.boot?.tenders || [];
}

export function tenderById(id) {
  return allTenders().find((t) => t.id === id) || null;
}

/* ------------------------------------------------------------------ */
/* New-project news feed                                               */
/* ------------------------------------------------------------------ */

export function allProjects() {
  return state.boot?.projects || [];
}

export function projectById(id) {
  return allProjects().find((p) => p.id === id) || null;
}

function matchesProjectQuery(project, query) {
  if (!query) return true;
  const haystack = norm(
    [
      project.title, project.country, project.sector, project.category,
      project.borrower, project.implementingAgency, project.summary,
      project.description, (project.tags || []).join(" "),
    ].join(" ")
  );
  return norm(query)
    .split(" ")
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

function projectPasses(project, facet = "") {
  const f = state.projectFilters;
  const minFit = f.engineeringOnly ? defaultMinFit() : 0;
  if ((project.relevance || 0) < minFit) return false;
  if (facet !== "region" && f.regions.size && !f.regions.has(project.region)) return false;
  if (facet !== "country" && f.countries.size && !f.countries.has(project.countryCode)) return false;
  if (facet !== "sector" && f.sectors.size && !f.sectors.has(project.sector)) return false;
  if (!matchesProjectQuery(project, f.search)) return false;
  return true;
}

export function filteredProjects() {
  const f = state.projectFilters;
  const items = allProjects().filter((p) => projectPasses(p));

  const approved = (p) => (p.approvedAt ? new Date(p.approvedAt).getTime() : 0);
  const closing = (p) => (p.closingAt ? new Date(p.closingAt).getTime() : Number.POSITIVE_INFINITY);
  const sorted = [...items];
  if (f.sort === "value") {
    sorted.sort((a, b) => (Number(b.budget) || 0) - (Number(a.budget) || 0));
  } else if (f.sort === "fit") {
    sorted.sort((a, b) => (b.relevance || 0) - (a.relevance || 0));
  } else if (f.sort === "country") {
    sorted.sort((a, b) => String(a.country || "").localeCompare(String(b.country || ""), "en"));
  } else if (f.sort === "title") {
    sorted.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "en"));
  } else if (f.sort === "closing") {
    sorted.sort((a, b) => closing(a) - closing(b));
  } else {
    sorted.sort((a, b) => approved(b) - approved(a));
  }
  return sorted;
}

/** Counts for a project facet, ignoring that facet's own selection. */
export function projectFacetCounts(facet) {
  const counts = new Map();
  for (const project of allProjects()) {
    if (!projectPasses(project, facet)) continue;
    const key = facet === "country" ? project.countryCode : facet === "region" ? project.region : project.sector;
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

export function projectActiveFilterCount() {
  const f = state.projectFilters;
  let n = 0;
  if (f.regions.size) n += 1;
  if (f.countries.size) n += 1;
  if (f.sectors.size) n += 1;
  if (f.engineeringOnly) n += 1;
  return n;
}

export function resetProjectFilters() {
  const f = state.projectFilters;
  f.regions.clear();
  f.countries.clear();
  f.sectors.clear();
  f.engineeringOnly = false;
  f.sort = "newest";
  f.search = "";
  f.visible = PROJECT_PAGE_SIZE;
}

export function pipelineFor(id) {
  return state.pipeline.find((p) => p.tenderId === id) || null;
}

export function toggleStar(id) {
  if (state.starred.has(id)) state.starred.delete(id);
  else state.starred.add(id);
  try {
    localStorage.setItem(STAR_KEY, JSON.stringify([...state.starred]));
  } catch {
    /* storage may be unavailable */
  }
  return state.starred.has(id);
}

export function setPipelineEntry(entry) {
  const index = state.pipeline.findIndex((p) => p.tenderId === entry.tenderId);
  if (index >= 0) state.pipeline[index] = entry;
  else state.pipeline.push(entry);
}

export function removePipelineEntry(tenderId) {
  state.pipeline = state.pipeline.filter((p) => p.tenderId !== tenderId);
}

export function defaultMinFit() {
  return state.boot?.config?.minFit ?? 45;
}

export function resolvedMinFit() {
  return state.filters.minFit === null ? defaultMinFit() : state.filters.minFit;
}

function matchesDeadline(tender, mode) {
  const days = tender.daysLeft;
  if (mode === "all") return true;
  if (mode === "open") return days === null || days >= 0;
  const limit = Number(mode);
  if (!Number.isFinite(limit)) return true;
  return days !== null && days >= 0 && days <= limit;
}

function matchesQuery(tender, query) {
  if (!query) return true;
  const haystack = norm(
    [tender.title, tender.client, tender.ref, tender.country, tender.sector, tender.category, tender.summary, (tender.tags || []).join(" ")].join(" ")
  );
  return norm(query)
    .split(" ")
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/** Tenders matching search, fit, deadline, source and "new only". */
export function baseFiltered() {
  const minFit = resolvedMinFit();
  const f = state.filters;
  const now = Date.now();
  return allTenders().filter((t) => {
    if ((t.relevance || 0) < minFit) return false;
    if (!matchesDeadline(t, f.deadline)) return false;
    if (f.sources.size && !f.sources.has(t.source)) return false;
    if (f.regions.size && !f.regions.has(t.region)) return false;
    if (f.tenderTypes.size && !f.tenderTypes.has(t.tenderType)) return false;
    if (f.currencies.size && !f.currencies.has(t.currency)) return false;
    if (f.sectors.size && !f.sectors.has(t.sector)) return false;
    if (f.hasBudget && !(t.budget && Number(t.budget) > 0)) return false;
    if (f.publishedWithin !== "any") {
      const published = t.publishedAt ? new Date(t.publishedAt).getTime() : 0;
      const cutoff = now - Number(f.publishedWithin) * 86_400_000;
      if (!published || published < cutoff) return false;
    }
    if (f.newOnly && !t.isNew) return false;
    if (!matchesQuery(t, state.search)) return false;
    return true;
  });
}

export function filteredTenders() {
  const f = state.filters;
  let items = baseFiltered();
  if (f.countries.size) items = items.filter((t) => f.countries.has(t.countryCode));
  if (f.categories.size) items = items.filter((t) => f.categories.has(t.category));
  if (f.starredOnly) items = items.filter((t) => state.starred.has(t.id));

  const sort = f.sort;
  const deadlineValue = (t) => (t.deadline ? new Date(t.deadline).getTime() : Number.POSITIVE_INFINITY);
  const itemsSorted = [...items];
  if (sort === "deadline") {
    itemsSorted.sort((a, b) => deadlineValue(a) - deadlineValue(b));
  } else if (sort === "newest") {
    itemsSorted.sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0));
  } else if (sort === "value") {
    itemsSorted.sort((a, b) => (Number(b.budget) || 0) - (Number(a.budget) || 0));
  } else if (sort === "title") {
    itemsSorted.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "en"));
  } else if (sort === "country") {
    itemsSorted.sort((a, b) => String(a.country || "").localeCompare(String(b.country || ""), "en"));
  } else if (sort === "client") {
    itemsSorted.sort((a, b) => String(a.client || "").localeCompare(String(b.client || ""), "en"));
  } else if (sort === "daysLeft") {
    itemsSorted.sort((a, b) => deadlineValue(a) - deadlineValue(b));
  } else {
    itemsSorted.sort((a, b) => {
      const fit = (b.relevance || 0) - (a.relevance || 0);
      if (fit !== 0) return fit;
      return deadlineValue(a) - deadlineValue(b);
    });
  }
  return itemsSorted;
}

/** Counts for a facet, ignoring that facet's own selection. */
export function facetCounts(facet) {
  const minFit = resolvedMinFit();
  const f = state.filters;
  const counts = new Map();
  for (const t of allTenders()) {
    if ((t.relevance || 0) < minFit) continue;
    if (!matchesDeadline(t, f.deadline)) continue;
    if (f.sources.size && !f.sources.has(t.source)) continue;
    if (f.newOnly && !t.isNew) continue;
    if (!matchesQuery(t, state.search)) continue;
    if (facet !== "country" && f.countries.size && !f.countries.has(t.countryCode)) continue;
    if (facet !== "category" && f.categories.size && !f.categories.has(t.category)) continue;
    if (facet !== "region" && f.regions.size && !f.regions.has(t.region)) continue;
    if (facet !== "sector" && f.sectors.size && !f.sectors.has(t.sector)) continue;
    const key = facet === "country" ? t.countryCode : facet === "region" ? t.region : facet === "sector" ? t.sector : t.category;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

export function activeFilterCount() {
  const f = state.filters;
  let n = 0;
  if (f.countries.size) n += 1;
  if (f.categories.size) n += 1;
  if (f.sources.size) n += 1;
  if (f.regions.size) n += 1;
  if (f.tenderTypes.size) n += 1;
  if (f.currencies.size) n += 1;
  if (f.sectors.size) n += 1;
  if (f.minFit !== null && f.minFit !== defaultMinFit()) n += 1;
  if (f.deadline !== "open") n += 1;
  if (f.publishedWithin !== "any") n += 1;
  if (f.hasBudget) n += 1;
  if (f.newOnly) n += 1;
  if (f.starredOnly) n += 1;
  return n;
}

export function resetFilters() {
  const f = state.filters;
  f.countries.clear();
  f.categories.clear();
  f.sources.clear();
  f.regions.clear();
  f.tenderTypes.clear();
  f.currencies.clear();
  f.sectors.clear();
  f.minFit = null;
  f.deadline = "open";
  f.publishedWithin = "any";
  f.hasBudget = false;
  f.newOnly = false;
  f.starredOnly = false;
  f.sort = "fit";
  state.visible = 24;
}

export function upcomingDeadlines(tenders, days = 7) {
  const out = [];
  const now = new Date();
  now.setUTCHours(0, 0, 0, 0);
  for (let i = 0; i < days; i += 1) {
    const day = new Date(now.getTime() + i * 86_400_000);
    out.push({ date: day, count: 0 });
  }
  for (const t of tenders) {
    if (!t.deadline) continue;
    const d = new Date(t.deadline);
    d.setUTCHours(0, 0, 0, 0);
    const diff = Math.round((d.getTime() - now.getTime()) / 86_400_000);
    if (diff >= 0 && diff < days) out[diff].count += 1;
  }
  return out;
}

export function topPriority(tenders, limit = 6) {
  return [...tenders]
    .filter((t) => t.daysLeft === null || t.daysLeft >= 0)
    .sort((a, b) => {
      const fit = (b.relevance || 0) - (a.relevance || 0);
      if (fit !== 0) return fit;
      const ad = a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY;
      const bd = b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY;
      return ad - bd;
    })
    .slice(0, limit);
}

export { norm };
