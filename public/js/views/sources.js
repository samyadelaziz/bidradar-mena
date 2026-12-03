import { esc, icon, num, relTime } from "../format.js";
import { state } from "../state.js";

const REGION_ORDER = ["GCC", "Levant", "North Africa", "Africa", "Development banks", "Other"];

function statusPill(status) {
  if (status === "syncing") return `<span class="source-status"><span class="pulse-dot syncing"></span> Syncing</span>`;
  if (status === "error") return `<span class="source-status"><span class="pulse-dot error"></span> Error</span>`;
  if (status === "ok") return `<span class="source-status"><span class="pulse-dot"></span> Live</span>`;
  return `<span class="source-status"><span class="pulse-dot"></span> Idle</span>`;
}

function liveSourceCard(source, sync) {
  const s = sync?.sources?.[source.id] || {};
  const stored = Number(s.stored ?? s.engineering ?? 0);
  const portal = source.portal;

  return `
    <article class="source-card">
      <div class="source-card-top">
        <span class="source-logo">${esc(source.flag)}</span>
        <div>
          <h3>${esc(source.name)}</h3>
          <div class="s-sub">${esc(source.country)} · ${esc(source.method)}</div>
        </div>
        ${statusPill(s.status)}
      </div>
      <p>${esc(source.description)}</p>
      ${s.error ? `<div class="source-error">${esc(s.error)}</div>` : ""}
      <div class="source-stats">
        <div><b>${num(s.fetched || 0)}</b><span>Fetched</span></div>
        <div><b>${num(stored)}</b><span>Relevant</span></div>
        <div><b>${esc(s.lastSync ? relTime(s.lastSync) : "—")}</b><span>Last sync</span></div>
      </div>
      <div class="source-links">
        <a class="section-link" href="${esc(portal)}" target="_blank" rel="noopener">Official portal ${icon("external")}</a>
        <button class="btn btn-sm" data-goto-source="${esc(source.id)}">View feed</button>
      </div>
    </article>`;
}

function portalCard(portal) {
  return `
    <a class="portal-card" href="${esc(portal.url)}" target="_blank" rel="noopener">
      <span class="country-badge">${esc(portal.code)}</span>
      <div>
        <b>${esc(portal.name)}</b>
        <p>${esc(portal.note)}</p>
      </div>
      ${icon("external")}
    </a>`;
}

function portalGroups() {
  const portals = state.boot?.officialPortals || [];
  const groups = new Map();
  for (const portal of portals) {
    const region = portal.region || "Other";
    if (!groups.has(region)) groups.set(region, []);
    groups.get(region).push(portal);
  }
  const ordered = [...groups.entries()].sort(
    (a, b) => (REGION_ORDER.indexOf(a[0]) + 1 || 99) - (REGION_ORDER.indexOf(b[0]) + 1 || 99)
  );
  return ordered.map(([region, items]) => `
    <div class="portals-group">
      <h3>${esc(region)}</h3>
      <div class="portal-grid">${items.map(portalCard).join("")}</div>
    </div>`).join("");
}

export function sourcesView() {
  const boot = state.boot;
  const sync = state.status || boot?.sync || {};
  const live = boot?.liveSources || [];
  const lastSync = sync.lastSync;
  const interval = boot?.config?.intervalMinutes;

  return `
    <div class="sources">
      <div class="sources-intro">
        <div>
          <h2>Sources &amp; coverage</h2>
          <p>${live.length} feeds are ingested automatically and normalised into one tender record. Everything else is a curated directory of official portals you can check directly.</p>
        </div>
        <span class="chip ${state.syncing ? "gold" : ""}">
          <span class="dot"></span>
          ${state.syncing ? "Sync running" : lastSync ? `Synced ${esc(relTime(lastSync))}` : "Not synced yet"}
        </span>
      </div>

      <div class="source-cards">
        ${live.map((source) => liveSourceCard(source, sync)).join("")}
      </div>

      <div class="note-box">
        ${icon("alert")}
        <div>
          <strong>How coverage works.</strong>
          Saudi Etimad is read directly from its public visitor feed, including full scope, fees, duration and location where published. World Bank consulting notices come from the open procurement API. UNDP and UNGM notices are parsed from UN procurement listings. Qatar Monaqasat, Morocco Marches Publics and EBRD procurement notices are read from their public pages.
          Kuwait, Bahrain, Oman, UAE, Jordan, Egypt, Turkey and other portals behind registration or JavaScript are listed below for direct checking.
          ${interval ? ` The cache refreshes every ${num(interval)} minutes while the server runs.` : ""}
        </div>
      </div>

      ${portalGroups()}

      <div class="note-box">
        ${icon("alert")}
        <div>
          <strong>Verify before you bid.</strong>
          This tool indexes public notices and scores them for consulting-engineering relevance. It is not an official procurement channel. Always confirm the deadline, fees, eligibility, site visit and submission method on the official portal, and treat the fit score as a prioritisation aid, not a bid decision.
        </div>
      </div>
    </div>`;
}
