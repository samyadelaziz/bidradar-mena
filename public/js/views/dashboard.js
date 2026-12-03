import {
  esc, icon, fitRing, deadlineLabel, deadlineClass, shortCountry,
  fmtShortDate, num, relTime,
} from "../format.js";
import {
  state, allTenders, defaultMinFit, upcomingDeadlines, topPriority,
} from "../state.js";

function hero(stats, engineering, syncing) {
  const total = allTenders().length;
  const last = state.boot?.sync?.lastSync || state.status?.lastSync;
  const countries = stats.countries || 0;

  if (!total) {
    return `
      <section class="hero">
        <div class="hero-copy">
          <span class="eyebrow gold">${icon("bolt")} First run</span>
          <h2>Your radar is on.<br><em>Waiting for the first sweep.</em></h2>
          <p>The cache is empty. BidRadar reads the Etimad public feed, World Bank consulting notices and UNDP procurement pages. The first sweep can take a few minutes.</p>
          <div class="hero-actions">
            ${syncing
              ? `<button class="btn" disabled>${icon("refresh", "icon spin-target syncing")} Sync running…</button>`
              : `<button class="btn btn-primary" data-action="refresh">${icon("refresh")} Start first sync</button>`}
            <a class="btn" href="#/sources">${icon("link")} Review sources</a>
          </div>
          <div class="hero-meta">
            <span><b>3</b> live sources</span>
            <span><b>19</b> MENA countries</span>
            <span><b>${esc(syncing ? "Running…" : "Idle")}</b> sync status</span>
          </div>
        </div>
        <div class="hero-visual">${radar()}</div>
      </section>`;
  }

  return `
    <section class="hero">
      <div class="hero-copy">
        <span class="eyebrow gold">${icon("radar")} Live consulting-engineering radar</span>
        <h2><em>${num(stats.engineering || 0)}</em> relevant opportunities<br>across ${num(countries)} countries.</h2>
        <p>Design, supervision, feasibility studies and project-management notices from Saudi Arabia, the wider Gulf, the Levant, North Africa and development banks — scored for firms like yours.</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="#/opportunities">${icon("list")} Browse opportunities</a>
          <a class="btn" href="#/pipeline">${icon("kanban")} Open pipeline</a>
        </div>
        <div class="hero-meta">
          <span><b>${num(stats.highFit || 0)}</b> strong fits</span>
          <span><b>${num(stats.closing7 || 0)}</b> closing this week</span>
          <span><b>${num(stats.new7 || 0)}</b> new in 7 days</span>
          <span><b>${esc(last ? relTime(last) : "not yet")}</b> last sync</span>
        </div>
      </div>
      <div class="hero-visual">${radar()}</div>
    </section>`;
}

function radar() {
  return `
    <div class="radar" aria-hidden="true">
      <span class="radar-axis h"></span>
      <span class="radar-axis v"></span>
      <span class="radar-sweep"></span>
      <span class="radar-dot gold d1"></span>
      <span class="radar-dot d2"></span>
      <span class="radar-dot d3"></span>
      <span class="radar-dot d4"></span>
      <span class="radar-center"></span>
      <span class="radar-label">MENA · live feed</span>
    </div>`;
}

function kpis(stats, engineering) {
  const items = [
    {
      label: "Engineering matches",
      value: stats.engineering || 0,
      sub: `of ${num(stats.total || 0)} notices cached`,
      icon: "radar",
    },
    {
      label: "Strong fit",
      value: stats.highFit || 0,
      sub: "score 75 and above",
      icon: "star",
    },
    {
      label: "Closing in 7 days",
      value: stats.closing7 || 0,
      sub: "submit or drop this week",
      icon: "clock",
    },
    {
      label: "Countries covered",
      value: stats.countries || 0,
      sub: "with at least one match",
      icon: "pin",
    },
  ];
  return `
    <div class="kpi-grid">
      ${items.map((item) => `
        <article class="kpi">
          <div class="kpi-top">
            <span class="kpi-label">${esc(item.label)}</span>
            <span class="kpi-icon">${icon(item.icon)}</span>
          </div>
          <div class="kpi-value">${num(item.value)}</div>
          <div class="kpi-sub">${esc(item.sub)}</div>
        </article>`).join("")}
    </div>`;
}

function priorityPanel(engineering) {
  const items = topPriority(engineering, 6);
  return `
    <section class="panel panel-pad">
      <div class="section-head">
        <div>
          <h2>Priority shortlist</h2>
          <p>Highest fit, closest deadline first.</p>
        </div>
        <a class="section-link" href="#/opportunities">All opportunities ${icon("arrow")}</a>
      </div>
      ${items.length
        ? `<div class="priority-list">
            ${items.map((t) => `
              <div class="priority-row" data-id="${esc(t.id)}" role="button" tabindex="0">
                ${fitRing(t.relevance)}
                <div>
                  <div class="priority-title" dir="auto">${esc(t.title)}</div>
                  <div class="priority-sub">
                    <span class="country-badge">${esc(shortCountry(t.countryCode))}</span>
                    <span>${esc(t.client || "Client not stated")}</span>
                    <span class="faint">·</span>
                    <span>${esc(t.category)}</span>
                  </div>
                </div>
                <div class="priority-side">
                  <b class="${deadlineClass(t.daysLeft)}">${esc(deadlineLabel(t.daysLeft))}</b>
                  <span>${esc(t.deadline ? fmtShortDate(t.deadline) : "Rolling")}</span>
                </div>
              </div>`).join("")}
          </div>`
        : `<div class="empty-state compact">
            <h3>No engineering matches yet</h3>
            <p>Lower the fit threshold in Opportunities, or run a refresh to pull new notices.</p>
          </div>`}
    </section>`;
}

function deadlinePanel(engineering) {
  const days = upcomingDeadlines(engineering, 7);
  const max = Math.max(1, ...days.map((d) => d.count));
  return `
    <section class="panel panel-pad">
      <div class="section-head">
        <div>
          <h2>Deadline pressure</h2>
          <p>Submissions due over the next seven days.</p>
        </div>
        <span class="chip gold">${num(days.reduce((sum, d) => sum + d.count, 0))} due</span>
      </div>
      <div class="deadline-chart">
        ${days.map((day, i) => {
          const height = day.count ? Math.max(8, Math.round((day.count / max) * 100)) : 3;
          const label = i === 0 ? "Today" : day.date.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
          return `
            <div class="day-col" title="${esc(fmtShortDate(day.date.toISOString()))}: ${day.count} due">
              <div class="day-bar-wrap">
                ${day.count ? `<span class="day-count">${day.count}</span>` : ""}
                <div class="day-bar ${day.count ? "" : "empty"}" style="height:${height}%"></div>
              </div>
              <span class="day-label">${esc(label)}</span>
            </div>`;
        }).join("")}
      </div>
    </section>`;
}

function countryPanel(stats) {
  const rows = (stats.countriesBreakdown || []).slice(0, 8);
  const max = Math.max(1, ...rows.map((r) => r.count));
  return `
    <section class="panel panel-pad">
      <div class="section-head">
        <div>
          <h2>Where the work is</h2>
          <p>Relevant notices by country.</p>
        </div>
        <a class="section-link" href="#/opportunities">Filter ${icon("arrow")}</a>
      </div>
      ${rows.length
        ? `<div class="country-list">
            ${rows.map((row) => {
              const country = state.boot?.countries?.find((c) => c.name === row.name);
              return `
                <div class="country-row">
                  <span class="country-badge">${esc(shortCountry(country?.code || ""))}</span>
                  <span class="country-name"><span>${esc(row.name)}</span></span>
                  <span class="country-count">${num(row.count)}</span>
                  <div class="country-bar"><i style="width:${Math.round((row.count / max) * 100)}%"></i></div>
                </div>`;
            }).join("")}
          </div>`
        : `<p class="muted" style="font-size:12px">No country data yet.</p>`}
    </section>`;
}

function mixPanel(stats) {
  const mix = (stats.categories || []).slice(0, 7);
  const total = mix.reduce((sum, c) => sum + c.count, 0);
  let cursor = 0;
  const stops = mix.map((c) => {
    const start = cursor;
    cursor += total ? (c.count / total) * 100 : 0;
    return `${c.color} ${start.toFixed(2)}% ${cursor.toFixed(2)}%`;
  });
  return `
    <section class="panel panel-pad">
      <div class="section-head">
        <div>
          <h2>Scope mix</h2>
          <p>What kind of consulting work is being bought.</p>
        </div>
      </div>
      ${mix.length
        ? `<div class="mix-wrap">
            <div class="donut" style="background:conic-gradient(${stops.join(",")})">
              <div class="donut-center"><b>${num(total)}</b><span>matches</span></div>
            </div>
            <div class="legend">
              ${mix.map((c) => `
                <div class="legend-row">
                  <span class="legend-dot" style="background:${esc(c.color)}"></span>
                  <span>${esc(c.name)}</span>
                  <b>${num(c.count)}</b>
                </div>`).join("")}
            </div>
          </div>`
        : `<p class="muted" style="font-size:12px">No category data yet.</p>`}
    </section>`;
}

function sourceStrip(sync) {
  const sources = state.boot?.liveSources || [];
  return `
    <div class="source-strip">
      ${sources.map((source) => {
        const s = sync?.sources?.[source.id] || {};
        const status = s.status || "idle";
        return `
          <button class="source-mini" data-goto-source="${esc(source.id)}" title="Filter opportunities from ${esc(source.name)}">
            <span class="mono-badge">${esc(source.flag)}</span>
            <div>
              <b>${esc(source.name)}</b>
              <span>${status === "ok"
                ? `${num(s.stored ?? s.engineering ?? 0)} relevant · ${esc(relTime(s.lastSync))}`
                : status === "syncing" ? "Syncing now…" : status === "error" ? "Sync error" : "Not synced yet"}</span>
            </div>
          </button>`;
      }).join("")}
    </div>`;
}

export function dashboardView() {
  const boot = state.boot;
  const stats = boot?.stats || {};
  const minFit = defaultMinFit();
  const engineering = allTenders().filter(
    (t) => (t.relevance || 0) >= minFit && (t.daysLeft === null || t.daysLeft >= 0)
  );
  const syncing = state.syncing;

  const banner = syncing
    ? `<div class="sync-banner">
        <span class="spinner"></span>
        <b>Sync in progress.</b>
        <span data-sync-message>${esc(state.status?.progress?.message || "Reading public procurement feeds…")}</span>
        <span class="pct" data-sync-pct>${state.status?.progress?.pct ? `${state.status.progress.pct}%` : ""}</span>
      </div>`
    : "";

  return `
    <div class="dash">
      ${hero(stats, engineering, syncing)}
      ${banner}
      ${allTenders().length ? kpis(stats, engineering) : ""}
      ${allTenders().length ? `
        <div class="dash-grid">
          ${priorityPanel(engineering)}
          ${deadlinePanel(engineering)}
        </div>
        <div class="dash-grid two">
          ${countryPanel(stats)}
          ${mixPanel(stats)}
        </div>
        ${sourceStrip(state.boot?.sync || state.status)}
      ` : ""}
    </div>`;
}
