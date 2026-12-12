import { api } from "./api.js";
import {
  state, theme, setTheme, allTenders, tenderById, toggleStar,
  resetFilters, resetProjectFilters, setPipelineEntry, pipelineFor,
  PROJECT_PAGE_SIZE, PROJECT_PAGE_STEP,
} from "./state.js";
import {
  esc, icon, fmtDateTime, relTime, num, debounce,
} from "./format.js";
import { dashboardView } from "./views/dashboard.js";
import { opportunitiesView, exportCsv } from "./views/opportunities.js";
import { projectsView } from "./views/projects.js";
import { pipelineView } from "./views/pipeline.js";
import { sourcesView } from "./views/sources.js";
import { initDrawer, openDrawer, closeDrawer, drawerOpen } from "./components/drawer.js";

const ROUTES = {
  dashboard: { title: "Dashboard", eyebrow: "Intelligence" },
  opportunities: { title: "Opportunities", eyebrow: "Tender feed" },
  projects: { title: "New Projects", eyebrow: "Project pipeline" },
  pipeline: { title: "Pipeline", eyebrow: "Bid management" },
  sources: { title: "Sources", eyebrow: "Data provenance" },
};

let pollTimer = 0;
let polling = false;
let dragId = null;
let suppressClick = false;

const view = document.getElementById("view");
const searchInput = document.getElementById("global-search");
const sidebar = document.getElementById("sidebar");
const scrim = document.getElementById("sidebar-scrim");
const refreshBtn = document.getElementById("refresh-btn");

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

function applyTheme(value) {
  document.documentElement.dataset.theme = value;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", value === "light" ? "#f3f0e9" : "#070c14");
}

applyTheme(theme());

document.getElementById("theme-toggle")?.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  setTheme(next);
  applyTheme(next);
});

/* ------------------------------------------------------------------ */
/* Routing                                                             */
/* ------------------------------------------------------------------ */

function currentRoute() {
  const hash = location.hash.replace(/^#\/?/, "").split("?")[0];
  return ROUTES[hash] ? hash : "dashboard";
}

function go(hash) {
  if (location.hash === hash) {
    state.route = currentRoute();
    render();
    return;
  }
  location.hash = hash;
}

function onRouteChange() {
  state.route = currentRoute();
  state.visible = 24;
  state.filtersOpen = false;
  render();
  window.scrollTo(0, 0);
  closeMobileNav();
}

window.addEventListener("hashchange", onRouteChange);

/* ------------------------------------------------------------------ */
/* Chrome (sidebar, topbar, footer)                                    */
/* ------------------------------------------------------------------ */

function syncStats() {
  return state.status?.counts || state.boot?.stats || {};
}

function updateChrome() {
  const route = state.route;
  const meta = ROUTES[route] || ROUTES.dashboard;
  document.getElementById("page-title").textContent = meta.title;
  document.getElementById("page-eyebrow").textContent = meta.eyebrow;
  document.title = `BidRadar MENA — ${meta.title}`;

  document.querySelectorAll("[data-nav]").forEach((el) => {
    el.classList.toggle("active", el.dataset.nav === route);
  });

  const stats = syncStats();
  document.getElementById("nav-count").textContent = num(stats.engineering || 0);

  const sidebarStats = document.getElementById("sidebar-stats");
  if (sidebarStats) {
    sidebarStats.innerHTML = `
      <div class="mini-stat"><b>${num(stats.engineering || 0)}</b><span>Matches</span></div>
      <div class="mini-stat"><b>${num(stats.closing7 || 0)}</b><span>Due ≤7d</span></div>`;
  }

  const sources = state.status?.sources || state.boot?.sync?.sources || {};
  const hasError = Object.values(sources).some((s) => s.status === "error");
  const lastSync = state.status?.lastSync || state.boot?.sync?.lastSync;
  const pct = state.status?.progress?.pct || 0;

  const pulse = document.getElementById("sidebar-pulse");
  const statusText = document.getElementById("sidebar-status");
  const note = document.getElementById("sidebar-note");
  const bar = document.getElementById("sidebar-progress");

  pulse.classList.toggle("syncing", state.syncing);
  pulse.classList.toggle("error", !state.syncing && hasError);

  if (state.syncing) {
    statusText.textContent = `Syncing${pct ? ` · ${pct}%` : "…"}`;
    if (note) note.textContent = state.status?.progress?.message || "Reading public procurement feeds…";
    if (bar) bar.style.width = `${Math.max(4, pct)}%`;
  } else if (hasError) {
    statusText.textContent = "Source issue";
    if (note) note.textContent = "One feed failed to refresh. Check Sources for the error.";
    if (bar) bar.style.width = "100%";
  } else {
    statusText.textContent = lastSync ? `Live · ${relTime(lastSync)}` : "Idle";
    if (note) note.textContent = "Public procurement feeds, refreshed automatically.";
    if (bar) bar.style.width = lastSync ? "100%" : "0%";
  }

  const topbarProgress = document.getElementById("topbar-progress");
  if (topbarProgress) topbarProgress.hidden = !state.syncing;

  const btnLabel = refreshBtn?.querySelector("span");
  if (btnLabel) btnLabel.textContent = state.syncing ? "Refreshing…" : "Refresh feed";
  refreshBtn?.querySelector(".spin-target")?.classList.toggle("syncing", state.syncing);

  const footer = document.getElementById("footer-sync");
  if (footer) footer.textContent = lastSync ? `Synced ${fmtDateTime(lastSync)}` : "Not synced yet";
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function render() {
  if (!state.boot) return;
  const route = state.route;
  let html = "";
  try {
    if (route === "opportunities") html = opportunitiesView();
    else if (route === "projects") html = projectsView();
    else if (route === "pipeline") html = pipelineView();
    else if (route === "sources") html = sourcesView();
    else html = dashboardView();
  } catch (error) {
    console.error(error);
    html = `<div class="error-screen">
      <svg class="icon"><use href="#i-alert"/></svg>
      <h2>Something went wrong rendering this view</h2>
      <p>${esc(error.message || "Unknown error")}</p>
      <button class="btn" data-action="retry-boot">Reload data</button>
    </div>`;
  }
  view.innerHTML = html;
  updateChrome();
}

function showBootError(error) {
  view.innerHTML = `
    <div class="error-screen">
      <svg class="icon"><use href="#i-alert"/></svg>
      <h2>Cannot reach the BidRadar server</h2>
      <p>${esc(error.message || "The API did not respond.")}</p>
      <p>Make sure the server is running with <code>node server.js</code> and that port 4700 is free.</p>
      <button class="btn btn-primary" data-action="retry-boot">Retry</button>
    </div>`;
}

function applyBoot(payload) {
  state.boot = payload;
  state.pipeline = payload.pipeline || [];
  state.status = payload.sync || null;
  state.syncing = Boolean(payload.sync?.syncing);
}

async function loadBoot() {
  try {
    const payload = await api.bootstrap();
    applyBoot(payload);
    state.bootError = null;
    render();
    schedulePoll(4000);
  } catch (error) {
    state.bootError = error.message;
    showBootError(error);
    updateChrome();
  }
}

async function reloadData({ announce = false } = {}) {
  try {
    const payload = await api.bootstrap();
    applyBoot(payload);
    render();
    if (announce) {
      const stats = payload.stats || {};
      toast(`Sync complete — ${num(stats.engineering || 0)} consulting-engineering matches`, "ok");
    }
  } catch (error) {
    toast(error.message, "err");
  }
}

/* ------------------------------------------------------------------ */
/* Sync status polling                                                 */
/* ------------------------------------------------------------------ */

function schedulePoll(delay) {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(pollStatus, delay);
}

async function pollStatus() {
  if (polling) return;
  polling = true;
  try {
    const status = await api.status();
    const wasSyncing = state.syncing;
    state.status = status;
    state.syncing = Boolean(status.syncing);
    updateChrome();

    if (state.syncing) {
      if (!wasSyncing) render();
      updateSyncBanners();
      schedulePoll(2500);
    } else {
      if (wasSyncing) await reloadData({ announce: true });
      schedulePoll(20000);
    }
  } catch {
    schedulePoll(30000);
  } finally {
    polling = false;
  }
}

function updateSyncBanners() {
  const message = state.status?.progress?.message || "Reading public procurement feeds…";
  const pct = state.status?.progress?.pct;
  document.querySelectorAll("[data-sync-message]").forEach((el) => {
    el.textContent = message;
  });
  document.querySelectorAll("[data-sync-pct]").forEach((el) => {
    el.textContent = pct ? `${pct}%` : "";
  });
}

async function startSync() {
  if (state.syncing) {
    toast("A sync is already running", "");
    return;
  }
  try {
    await api.refreshFeed();
    state.syncing = true;
    render();
    updateChrome();
    toast("Sync started — reading public feeds", "ok");
    schedulePoll(1200);
  } catch (error) {
    toast(error.message, "err");
  }
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */

function toast(message, kind = "") {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.innerHTML = `${icon(kind === "err" ? "alert" : kind === "ok" ? "check" : "bolt")}<span>${esc(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(6px)";
    setTimeout(() => el.remove(), 220);
  }, 3800);
}

/* ------------------------------------------------------------------ */
/* Mobile navigation                                                   */
/* ------------------------------------------------------------------ */

function openMobileNav() {
  sidebar.classList.add("open");
  scrim.hidden = false;
  document.body.classList.add("no-scroll");
}

function closeMobileNav() {
  sidebar.classList.remove("open");
  scrim.hidden = true;
  if (!drawerOpen()) document.body.classList.remove("no-scroll");
}

document.getElementById("mobile-menu")?.addEventListener("click", openMobileNav);
scrim?.addEventListener("click", closeMobileNav);

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

const applySearch = debounce(() => {
  state.search = searchInput.value.trim();
  state.visible = 24;
  if (state.route !== "opportunities") {
    go("#/opportunities");
  } else {
    render();
  }
}, 180);

searchInput?.addEventListener("input", applySearch);

const applyProjectSearch = debounce(() => {
  const el = document.getElementById("project-search");
  const value = el?.value ?? state.projectFilters.search;
  const pos = el?.selectionStart ?? value.length;
  state.projectFilters.search = value.trim();
  state.projectFilters.visible = 18;
  render();
  const next = document.getElementById("project-search");
  if (next) {
    next.focus();
    next.setSelectionRange(pos, pos);
  }
}, 220);

document.addEventListener("keydown", (event) => {
  const target = event.target;
  const typing = target instanceof HTMLElement
    && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);

  if (event.key === "/" && !typing) {
    event.preventDefault();
    searchInput?.focus();
    searchInput?.select();
    return;
  }
  if (event.key === "Escape") {
    if (drawerOpen()) {
      closeDrawer();
    } else if (sidebar.classList.contains("open")) {
      closeMobileNav();
    } else if (typing && target === searchInput) {
      searchInput.blur();
    }
  }
});

/* ------------------------------------------------------------------ */
/* Filter and list events                                              */
/* ------------------------------------------------------------------ */

function syncSearchField() {
  if (searchInput && searchInput.value !== state.search) searchInput.value = state.search;
}

view.addEventListener("click", async (event) => {
  const actionEl = event.target.closest("[data-action]");
  if (actionEl) {
    const action = actionEl.dataset.action;
    if (action === "star") {
      event.stopPropagation();
      const id = actionEl.dataset.id;
      const on = toggleStar(id);
      toast(on ? "Added to shortlist" : "Removed from shortlist", "ok");
      render();
      return;
    }
    if (action === "refresh") {
      startSync();
      return;
    }
    if (action === "reset-filters") {
      resetFilters();
      state.search = "";
      syncSearchField();
      render();
      return;
    }
    if (action === "reset-project-filters") {
      resetProjectFilters();
      render();
      return;
    }
    if (action === "load-more") {
      state.visible += 24;
      render();
      return;
    }
    if (action === "projects-load-more") {
      state.projectFilters.visible += PROJECT_PAGE_STEP;
      render();
      return;
    }
    if (action === "export-csv") {
      exportCsv();
      toast("CSV exported", "ok");
      return;
    }
    if (action === "toggle-filters") {
      state.filtersOpen = !state.filtersOpen;
      document.getElementById("filters-panel")?.classList.toggle("open", state.filtersOpen);
      return;
    }
    if (action === "retry-boot") {
      loadBoot();
      return;
    }
  }

  const removeEl = event.target.closest("[data-remove]");
  if (removeEl) {
    const key = removeEl.dataset.remove;
    if (key.startsWith("country:")) state.filters.countries.delete(key.slice(8));
    else if (key.startsWith("category:")) state.filters.categories.delete(key.slice(9));
    else if (key.startsWith("source:")) state.filters.sources.delete(key.slice(7));
    else if (key.startsWith("region:")) state.filters.regions.delete(key.slice(8));
    else if (key.startsWith("type:")) state.filters.tenderTypes.delete(key.slice(5));
    else if (key.startsWith("currency:")) state.filters.currencies.delete(key.slice(9));
    else if (key.startsWith("sector:")) state.filters.sectors.delete(key.slice(8));
    else if (key === "fit") state.filters.minFit = null;
    else if (key === "deadline") state.filters.deadline = "open";
    else if (key === "published") state.filters.publishedWithin = "any";
    else if (key === "budget") state.filters.hasBudget = false;
    else if (key === "new") state.filters.newOnly = false;
    else if (key === "starred") state.filters.starredOnly = false;
    else if (key === "query") {
      state.search = "";
      syncSearchField();
    }
    state.visible = 24;
    render();
    return;
  }

  const deadlineEl = event.target.closest("[data-deadline]");
  if (deadlineEl) {
    state.filters.deadline = deadlineEl.dataset.deadline;
    state.visible = 24;
    render();
    return;
  }

  const sourceEl = event.target.closest("[data-source]");
  if (sourceEl) {
    const id = sourceEl.dataset.source;
    if (state.filters.sources.has(id)) state.filters.sources.delete(id);
    else state.filters.sources.add(id);
    state.visible = 24;
    render();
    return;
  }

  const regionEl = event.target.closest("[data-region]");
  if (regionEl) {
    const id = regionEl.dataset.region;
    if (state.filters.regions.has(id)) state.filters.regions.delete(id);
    else state.filters.regions.add(id);
    state.visible = 24;
    render();
    return;
  }

  const currencyEl = event.target.closest("[data-currency]");
  if (currencyEl) {
    const id = currencyEl.dataset.currency;
    if (state.filters.currencies.has(id)) state.filters.currencies.delete(id);
    else state.filters.currencies.add(id);
    state.visible = 24;
    render();
    return;
  }

  const sectorEl = event.target.closest("[data-sector]");
  if (sectorEl) {
    const id = sectorEl.dataset.sector;
    if (state.filters.sectors.has(id)) state.filters.sectors.delete(id);
    else state.filters.sectors.add(id);
    state.visible = 24;
    render();
    return;
  }

  const publishedEl = event.target.closest("[data-published]");
  if (publishedEl) {
    state.filters.publishedWithin = publishedEl.dataset.published;
    state.visible = 24;
    render();
    return;
  }

  const projectRegionEl = event.target.closest("[data-project-region]");
  if (projectRegionEl) {
    const id = projectRegionEl.dataset.projectRegion;
    const set = state.projectFilters.regions;
    if (set.has(id)) set.delete(id);
    else set.add(id);
    state.projectFilters.visible = PROJECT_PAGE_SIZE;
    render();
    return;
  }

  const projectRemoveEl = event.target.closest("[data-project-remove]");
  if (projectRemoveEl) {
    const key = projectRemoveEl.dataset.projectRemove;
    if (key.startsWith("region:")) state.projectFilters.regions.delete(key.slice(7));
    else if (key.startsWith("sector:")) state.projectFilters.sectors.delete(key.slice(7));
    else if (key.startsWith("country:")) state.projectFilters.countries.delete(key.slice(8));
    else if (key === "engineering") state.projectFilters.engineeringOnly = false;
    else if (key === "query") state.projectFilters.search = "";
    state.projectFilters.visible = PROJECT_PAGE_SIZE;
    render();
    return;
  }

  const gotoSource = event.target.closest("[data-goto-source]");
  if (gotoSource) {
    state.filters.sources.clear();
    state.filters.sources.add(gotoSource.dataset.gotoSource);
    state.visible = 24;
    go("#/opportunities");
    return;
  }

  if (suppressClick) return;
  const card = event.target.closest(".tender-card, .priority-row, .pipeline-card");
  if (card && card.dataset.id) {
    openDrawer(card.dataset.id);
  }
});

view.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const card = event.target.closest(".tender-card, .priority-row, .pipeline-card");
  if (!card || event.target.closest("[data-action]")) return;
  event.preventDefault();
  if (card.dataset.id) openDrawer(card.dataset.id);
});

view.addEventListener("change", (event) => {
  const el = event.target;
  if (el.id === "project-sort") {
    state.projectFilters.sort = el.value;
    render();
    return;
  }
  if (el.id === "sort-select") {
    state.filters.sort = el.value;
    render();
    return;
  }
  if (el.hasAttribute("data-project-engineering")) {
    state.projectFilters.engineeringOnly = el.checked;
    state.projectFilters.visible = PROJECT_PAGE_SIZE;
    render();
    return;
  }
  if (el.dataset.projectSector) {
    const id = el.dataset.projectSector;
    if (el.checked) state.projectFilters.sectors.add(id);
    else state.projectFilters.sectors.delete(id);
    state.projectFilters.visible = PROJECT_PAGE_SIZE;
    render();
    return;
  }
  if (el.dataset.projectCountry) {
    const code = el.dataset.projectCountry;
    if (el.checked) state.projectFilters.countries.add(code);
    else state.projectFilters.countries.delete(code);
    state.projectFilters.visible = PROJECT_PAGE_SIZE;
    render();
    return;
  }
  if (el.id === "fit-range") {
    state.filters.minFit = Number(el.value);
    state.visible = 24;
    render();
    return;
  }
  if (el.dataset.filter === "newOnly") {
    state.filters.newOnly = el.checked;
    state.visible = 24;
    render();
    return;
  }
  if (el.dataset.filter === "starredOnly") {
    state.filters.starredOnly = el.checked;
    state.visible = 24;
    render();
    return;
  }
  if (el.dataset.country) {
    const code = el.dataset.country;
    if (el.checked) state.filters.countries.add(code);
    else state.filters.countries.delete(code);
    state.visible = 24;
    render();
    return;
  }
  if (el.dataset.category) {
    const id = el.dataset.category;
    if (el.checked) state.filters.categories.add(id);
    else state.filters.categories.delete(id);
    state.visible = 24;
    render();
    return;
  }
  if (el.dataset.tendertype) {
    const id = el.dataset.tendertype;
    if (el.checked) state.filters.tenderTypes.add(id);
    else state.filters.tenderTypes.delete(id);
    state.visible = 24;
    render();
    return;
  }
  if (el.dataset.sector) {
    const id = el.dataset.sector;
    if (el.checked) state.filters.sectors.add(id);
    else state.filters.sectors.delete(id);
    state.visible = 24;
    render();
    return;
  }
  if (el.dataset.filter === "hasBudget") {
    state.filters.hasBudget = el.checked;
    state.visible = 24;
    render();
    return;
  }
});

view.addEventListener("input", (event) => {
  if (event.target.id === "fit-range") {
    const out = document.getElementById("fit-value");
    if (out) out.textContent = event.target.value;
  }
  if (event.target.id === "project-search") {
    applyProjectSearch();
  }
});

/* ------------------------------------------------------------------ */
/* Pipeline drag & drop                                                */
/* ------------------------------------------------------------------ */

view.addEventListener("dragstart", (event) => {
  const card = event.target.closest(".pipeline-card");
  if (!card) return;
  dragId = card.dataset.id;
  card.style.opacity = "0.45";
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", dragId);
});

view.addEventListener("dragend", (event) => {
  const card = event.target.closest(".pipeline-card");
  if (card) card.style.opacity = "";
  dragId = null;
  document.querySelectorAll(".pipeline-col.drag-over").forEach((el) => el.classList.remove("drag-over"));
});

view.addEventListener("dragover", (event) => {
  const zone = event.target.closest("[data-drop]");
  if (!zone || !dragId) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  zone.closest(".pipeline-col")?.classList.add("drag-over");
});

view.addEventListener("dragleave", (event) => {
  const zone = event.target.closest("[data-drop]");
  if (!zone) return;
  if (!zone.contains(event.relatedTarget)) zone.closest(".pipeline-col")?.classList.remove("drag-over");
});

view.addEventListener("drop", async (event) => {
  const zone = event.target.closest("[data-drop]");
  if (!zone) return;
  event.preventDefault();
  const id = dragId || event.dataTransfer.getData("text/plain");
  const status = zone.dataset.drop;
  zone.closest(".pipeline-col")?.classList.remove("drag-over");
  dragId = null;
  if (!id || !status) return;

  const tender = tenderById(id);
  const existing = pipelineFor(id);
  if (existing?.status === status) return;

  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 320);

  try {
    const { entry } = await api.setPipeline(id, {
      status,
      notes: existing?.notes || "",
      owner: existing?.owner || "",
    });
    setPipelineEntry(entry);
    render();
    toast(`${tender ? tender.title.slice(0, 48) : "Tender"} → ${status}`, "ok");
  } catch (error) {
    toast(error.message, "err");
  }
});

/* ------------------------------------------------------------------ */
/* Drawer / global custom events                                       */
/* ------------------------------------------------------------------ */

document.addEventListener("bidradar:toast", (event) => {
  toast(event.detail?.message || "", event.detail?.kind || "");
});

document.addEventListener("bidradar:star", () => {
  if (state.route === "opportunities" || state.route === "pipeline") render();
});

document.addEventListener("bidradar:pipeline", () => {
  if (state.route === "pipeline" || state.route === "dashboard") render();
});

document.addEventListener("bidradar:refresh-tender", (event) => {
  const tender = event.detail?.tender;
  if (!tender) return;
  const index = allTenders().findIndex((t) => t.id === tender.id);
  if (index >= 0) {
    state.boot.tenders[index] = { ...state.boot.tenders[index], ...tender };
    if (state.route === "opportunities" || state.route === "dashboard") render();
  }
});

/* ------------------------------------------------------------------ */
/* Topbar actions                                                      */
/* ------------------------------------------------------------------ */

refreshBtn?.addEventListener("click", startSync);

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

initDrawer();
state.route = currentRoute();
if (!location.hash) history.replaceState(null, "", "#/dashboard");
updateChrome();
loadBoot();

// Debug handle for the browser console (client-side state only).
window.__bidradar = { state, render, openDrawer };
