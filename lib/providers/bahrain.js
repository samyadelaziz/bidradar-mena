import { request, getText } from "../http.js";
import { classify } from "../classify.js";
import {
  cleanText,
  decodeEntities,
  parseDate,
  stripHtml,
  truncate,
  detectLanguage,
  extractContact,
} from "../text.js";
import { applyConstruction } from "../construction.js";

const BASE = "https://www.tenderboard.gov.bh";
const LISTING = `${BASE}/Templates/TenderBoardWebService.aspx/GetCurrentPublicTenderByPage`;

function plain(html) {
  return cleanText(stripHtml(decodeEntities(html)));
}

function numberFrom(value) {
  const cleaned = String(value || "").replace(/[^\d.]/g, "");
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : 0;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function between(body, start, end) {
  const match = body.match(new RegExp(`${escapeRegExp(start)}\\s*:?\\s*([\\s\\S]*?)\\s*${escapeRegExp(end)}`, "i"));
  return match ? cleanText(match[1]) : "";
}

/** Parse the HTML rows returned by the Tender Board web service. */
export function parseBahrainListing(html) {
  const rows = [];
  const chunks = String(html).split(/(?=<div[^>]*class="rows")/i).slice(1);

  for (const chunk of chunks) {
    const open = chunk.match(/<div[^>]*class="rows"[^>]*>/i)?.[0] || "";
    if (!open) continue;

    const columns = {};
    for (const column of chunk.matchAll(/<div class="column[^"]*" data-label="([^"]*)">([\s\S]*?)<\/div>/gi)) {
      columns[plain(column[1])] = column[2];
    }

    const subject = columns["No./Tender Subject"] || "";
    const anchor = subject.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!anchor) continue;

    const href = decodeEntities(anchor[1]);
    const span = anchor[2].match(/<span[^>]*>([\s\S]*?)<\/span>/i);
    const ref = plain(span?.[1] || "");
    const title = plain(anchor[2].replace(/<span[\s\S]*?<\/span>/i, ""));

    rows.push({
      index: open.match(/data-index=['"]([^'"]*)['"]/i)?.[1] || "",
      href,
      url: new URL(href, BASE).toString(),
      ref,
      title: title || ref,
      type: plain(columns["Tender Type"] || ""),
      authority: plain(columns["Purchasing Authority"] || ""),
      published: plain(columns["Publish Date"] || ""),
      purchaseBefore: plain(columns["Purchase Before"] || ""),
      closing: plain(columns["Closing Date"] || ""),
    });
  }

  return rows;
}

function mapRow(row, nowIso) {
  const title = cleanText(row.title);
  const client = cleanText(row.authority || "Government of Bahrain");
  const type = cleanText(row.type || "Tender");
  const activity = /pre-?qualification/i.test(type) ? "Pre-qualification" : "Public tender";
  const fit = classify({ title, activity, client, method: type });
  const description = truncate(
    [
      `Tender type: ${type}`,
      `Purchasing authority: ${client}`,
      row.published ? `Published: ${row.published}` : "",
      row.purchaseBefore ? `Documents purchase before: ${row.purchaseBefore}` : "",
      row.closing ? `Closing: ${row.closing}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    2000
  );

  return {
    id: `bahrain:${row.ref || row.index || row.url}`,
    source: "bahrain",
    sourceLabel: "Bahrain Tender Board",
    sourceCountry: "Bahrain",
    ref: cleanText(row.ref || row.index),
    title,
    client,
    branch: "",
    country: "Bahrain",
    countryCode: "BH",
    region: "GCC",
    city: null,
    category: fit.category,
    sector: fit.sector,
    tags: fit.tags,
    description,
    summary: truncate(description, 260),
    publishedAt: parseDate(row.published),
    deadline: parseDate(row.closing),
    openingAt: null,
    tenderType: type,
    activity,
    fees: null,
    currency: "BHD",
    budget: null,
    contact: null,
    url: row.url,
    relevance: fit.score,
    fitReasons: fit.reasons,
    engineering: fit.engineering,
    language: detectLanguage(title),
    status: "open",
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
    detailAt: null,
    detail: null,
    raw: {
      index: row.index,
      purchaseBefore: row.purchaseBefore,
    },
  };
}

async function postPage(page) {
  const body = JSON.stringify({
    tenderNumber: "",
    ministry: "0",
    category: "0",
    tendertype: "0",
    closingDate_filter: "",
    publicTenderOnly: "true",
    prequalificationOnly: "false",
    auctionOnly: "false",
    sortingType: "0",
    listPage: "mainList",
    Page: String(page),
    smeTendersOnly: "false",
    sectionName: "",
  });
  const response = await request(LISTING, {
    method: "POST",
    body,
    timeout: 45000,
    retries: 1,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      Accept: "application/json, text/javascript, */*",
      "X-Requested-With": "XMLHttpRequest",
    },
  });
  const payload = JSON.parse(response.text);
  return typeof payload?.d === "string" ? payload.d : "";
}

/** Read the public Bahrain Tender Board listing (10 rows per page). */
export async function fetchBahrain({ onProgress, maxPages = 10 } = {}) {
  onProgress?.({ message: "Reading Bahrain Tender Board…" });
  const nowIso = new Date().toISOString();
  const seen = new Map();
  let pagesRead = 0;

  for (let page = 1; page <= maxPages; page += 1) {
    onProgress?.({
      message: `Reading Bahrain Tender Board — page ${page} (${seen.size} collected)`,
    });

    let html;
    try {
      html = await postPage(page);
    } catch {
      break;
    }

    const rows = parseBahrainListing(html);
    pagesRead += 1;
    if (!rows.length) break;

    let added = 0;
    for (const row of rows) {
      const mapped = mapRow(row, nowIso);
      if (mapped.deadline && new Date(mapped.deadline).getTime() < Date.now() - 86_400_000) continue;
      if (!seen.has(mapped.id)) {
        seen.set(mapped.id, mapped);
        added += 1;
      }
    }
    if (!added) break;
  }

  const tenders = [...seen.values()];
  onProgress?.({ count: tenders.length });
  return { tenders, scanned: seen.size, pages: pagesRead };
}

/** Parse the public detail page for scope, fees, bond, dates and contact. */
export async function enrichBahrain(tender) {
  if (!tender?.url) return tender;

  let html;
  try {
    html = await getText(tender.url, { timeout: 40000, retries: 1 });
  } catch {
    return tender;
  }

  const body = plain(html);
  const description = between(body, "Tender Description", "Issued by");
  const issuedBy = between(body, "Issued by", "Internal/External");
  const invitation = between(body, "Invitation Method", "Classification/CPV Codes");
  const classification = between(body, "Classification/CPV Codes", "Initial Bond");
  const duration = between(body, "Contract Duration", "Is Alternate Bid Allowed");
  const published = between(body, "Publish Date", "Purchase Before");
  const purchaseBefore = between(body, "Purchase Before", "Closing Date");
  const closing = between(body, "Closing Date", "Opening Date");
  const opening = body.match(/Opening Date\s*:?\s*([\s\S]*?)\s*Is this tender/i)?.[1] || "";
  const bond = body.match(/Initial Bond\s*:?\s*(?:BD\s*)?([\d,.]+)/i)?.[1] || "";
  const fees = body.match(/Tender Fees\s*:?\s*(?:BD\s*)?([\d,.]+)/i)?.[1] || "";
  const validity = body.match(/Initial Bond Validity Period \(Days\)\s*:?\s*([\d]+)/i)?.[1] || "";
  const notes = between(body, "Additional Notes", "The purpose of this tender");

  const fullDescription = truncate(
    [
      description,
      classification ? `Classification: ${classification}` : "",
      duration ? `Contract duration: ${duration}` : "",
      invitation ? `Invitation method: ${invitation}` : "",
      notes ? `Notes: ${truncate(notes, 1500)}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    6000
  );

  const client = cleanText(issuedBy || tender.client);
  const enriched = {
    ...tender,
    client,
    title: cleanText(tender.title || description.slice(0, 160)),
    description: fullDescription || tender.description,
    summary: truncate(fullDescription || tender.description, 260),
    publishedAt: parseDate(published) || tender.publishedAt,
    deadline: parseDate(closing) || tender.deadline,
    openingAt: parseDate(opening) || tender.openingAt,
    tenderType: cleanText(invitation || tender.tenderType),
    activity: cleanText(classification || tender.activity),
    fees: {
      documents: numberFrom(fees),
      financial: numberFrom(bond),
    },
    contact: extractContact(body, client) || tender.contact,
    detailAt: new Date().toISOString(),
    raw: {
      ...(tender.raw || {}),
      purchaseBefore: cleanText(purchaseBefore),
      validity: numberFrom(validity),
      classification: cleanText(classification),
    },
  };

  if (fullDescription.length > 30) {
    const fit = classify({
      title: enriched.title,
      description: fullDescription,
      activity: `${enriched.activity} ${invitation}`,
      client,
      method: enriched.tenderType,
    });
    enriched.category = fit.category;
    enriched.sector = fit.sector;
    enriched.relevance = fit.score;
    enriched.fitReasons = fit.reasons;
    enriched.tags = fit.tags;
    enriched.engineering = fit.engineering;
  }

  return applyConstruction(enriched, body);
}

export const bahrainSource = {
  id: "bahrain",
  name: "Bahrain Tender Board",
  country: "Bahrain",
  description: "Open government tenders and pre-qualifications from the Bahrain Tender Board",
  portal: `${BASE}/Tenders/PublicTenders/`,
};
