import {
  esc, icon, fitRing, deadlineLabel, deadlineClass, shortCountry,
  fmtShortDate, num, truncate,
} from "../format.js";
import { state } from "../state.js";

export function tenderCard(tender) {
  const starred = state.starred.has(tender.id);
  const tags = (tender.tags || []).slice(0, 3);
  const summary = tender.summary && tender.summary !== tender.title ? truncate(tender.summary, 190) : "";
  const sideLabel = deadlineLabel(tender.daysLeft);
  const sideSub = tender.deadline ? fmtShortDate(tender.deadline) : "Open call";
  const budget = Number(tender.budget) > 0
    ? `<span class="tag">${esc(tender.currency || "")} ${num(Math.round(tender.budget))}</span>`
    : "";

  return `
    <article class="tender-card ${starred ? "is-starred" : ""}" data-id="${esc(tender.id)}" tabindex="0"
      role="button" aria-label="Open ${esc(tender.title)}">
      ${fitRing(tender.relevance)}
      <div class="card-main">
        <div class="card-top">
          <span class="country-badge" title="${esc(tender.country)}">${esc(shortCountry(tender.countryCode))}</span>
          ${tender.isNew ? `<span class="chip new">New</span>` : ""}
          <span class="chip">${esc(tender.sourceLabel || tender.source)}</span>
          <span class="chip gold">${esc(tender.category)}</span>
          <span class="card-ref">${esc(tender.ref || "")}</span>
          <button class="star-btn ${starred ? "on" : ""}" data-action="star" data-id="${esc(tender.id)}"
            aria-label="${starred ? "Remove from shortlist" : "Add to shortlist"}" title="Shortlist">
            ${icon("star")}
          </button>
        </div>
        <h3 class="card-title" dir="auto">${esc(tender.title)}</h3>
        <div class="card-client">
          ${icon("building")}
          <span dir="auto">${esc(tender.client || "Client not stated")}</span>
        </div>
        ${summary ? `<p class="card-summary" dir="auto">${esc(summary)}</p>` : ""}
        <div class="card-tags">
          ${tender.sector && tender.sector !== "General" ? `<span class="tag">${esc(tender.sector)}</span>` : ""}
          ${tags.map((tag) => `<span class="tag">${esc(tag)}</span>`).join("")}
          ${budget}
        </div>
      </div>
      <div class="card-side">
        <b class="${deadlineClass(tender.daysLeft)}">${esc(sideLabel)}</b>
        <span>${esc(sideSub)}</span>
        <span class="card-arrow">${icon("chevron")}</span>
      </div>
    </article>`;
}

export function emptyState({ title, body, action = "" }) {
  return `
    <div class="empty-state">
      <div class="empty-icon">${icon("search")}</div>
      <h3>${esc(title)}</h3>
      <p>${esc(body)}</p>
      ${action}
    </div>`;
}
