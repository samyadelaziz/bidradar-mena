import {
  esc, icon, deadlineLabel, deadlineClass, shortCountry, num,
} from "../format.js";
import { state, tenderById } from "../state.js";

const COLUMNS = [
  { id: "watching", label: "Watching", icon: "eye" },
  { id: "preparing", label: "Preparing", icon: "pen" },
  { id: "submitted", label: "Submitted", icon: "send" },
  { id: "won", label: "Won", icon: "trophy" },
  { id: "lost", label: "Lost", icon: "x-circle" },
];

function card(entry, tender) {
  return `
    <article class="pipeline-card" draggable="true" data-id="${esc(tender.id)}" data-status="${esc(entry.status)}" tabindex="0">
      <div class="p-top">
        <span class="country-badge">${esc(shortCountry(tender.countryCode))}</span>
        <span class="chip gold">${esc(tender.category)}</span>
      </div>
      <div class="p-title" dir="auto">${esc(tender.title)}</div>
      <div class="p-client" dir="auto">${esc(tender.client || "Client not stated")}</div>
      <div class="p-foot">
        <b>Fit ${num(tender.relevance)}</b>
        <span class="${deadlineClass(tender.daysLeft)}">${esc(deadlineLabel(tender.daysLeft))}</span>
      </div>
    </article>`;
}

function column(column, entries) {
  const cards = entries
    .map((entry) => {
      const tender = tenderById(entry.tenderId);
      return tender ? card(entry, tender) : "";
    })
    .filter(Boolean)
    .join("");

  return `
    <section class="pipeline-col ${column.id}" data-status="${column.id}">
      <div class="pipeline-col-head">
        ${icon(column.icon)}
        <span>${column.label}</span>
        <span class="count">${entries.length}</span>
      </div>
      <div class="pipeline-cards" data-drop="${column.id}">
        ${cards || `<div class="pipeline-empty">Drag a tender here</div>`}
      </div>
    </section>`;
}

export function pipelineView() {
  const counts = Object.fromEntries(COLUMNS.map((c) => [c.id, 0]));
  const grouped = Object.fromEntries(COLUMNS.map((c) => [c.id, []]));
  for (const entry of state.pipeline) {
    if (!tenderById(entry.tenderId)) continue;
    if (!grouped[entry.status]) continue;
    grouped[entry.status].push(entry);
    counts[entry.status] += 1;
  }
  for (const key of Object.keys(grouped)) {
    grouped[key].sort((a, b) => {
      const ta = tenderById(a.tenderId);
      const tb = tenderById(b.tenderId);
      const da = ta?.deadline ? new Date(ta.deadline).getTime() : Number.POSITIVE_INFINITY;
      const db = tb?.deadline ? new Date(tb.deadline).getTime() : Number.POSITIVE_INFINITY;
      return da - db;
    });
  }

  const tracked = COLUMNS.reduce((sum, c) => sum + counts[c.id], 0);
  const active = counts.watching + counts.preparing + counts.submitted;
  const decided = counts.won + counts.lost;
  const winRate = decided ? Math.round((counts.won / decided) * 100) : null;

  return `
    <div class="pipeline">
      <div class="pipeline-head">
        <div>
          <h2>Bid pipeline</h2>
          <p>Drag a tender between stages. Everything is saved to the local database.</p>
        </div>
        <div class="pipeline-total">
          <div><b>${num(active)}</b><span>Active</span></div>
          <div><b>${num(counts.submitted)}</b><span>Submitted</span></div>
          <div><b>${num(counts.won)}</b><span>Won</span></div>
          <div><b>${winRate === null ? "—" : `${winRate}%`}</b><span>Win rate</span></div>
        </div>
      </div>
      ${tracked
        ? `<div class="pipeline-board">
            ${COLUMNS.map((c) => column(c, grouped[c.id])).join("")}
          </div>`
        : `<div class="empty-state">
            <div class="empty-icon">${icon("kanban")}</div>
            <h3>Your pipeline is empty</h3>
            <p>Open an opportunity and pick a stage — watching, preparing, submitted, won or lost. Tracked bids appear here and can be dragged between stages.</p>
            <a class="btn btn-primary" href="#/opportunities">${icon("list")} Browse opportunities</a>
          </div>`}
    </div>`;
}
