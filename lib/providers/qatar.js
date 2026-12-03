import { getText, sleep } from "../http.js";
import { classify } from "../classify.js";
import { cleanText, decodeEntities, parseDate, stripHtml, truncate, detectLanguage, extractContact } from "../text.js";
import { applyConstruction } from "../construction.js";

const BASE = "https://monaqasat.mof.gov.qa";
const LISTING = `${BASE}/TendersOnlineServices/AvailableMinistriesTenders`;

function plain(html) {
  return cleanText(stripHtml(decodeEntities(html)));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cardValue(block, label) {
  const re = new RegExp(
    `<span class="card-label">\\s*(?:<label>)?\\s*${escapeRegExp(label)}\\s*(?:</label>)?\\s*</span>\\s*` +
      `<span class="card-title">\\s*(?:<span>|<label>)?([\\s\\S]*?)(?:</span>|</label>)\\s*</span>`,
    "i"
  );
  return plain(block.match(re)?.[1]);
}

function numberFrom(value) {
  const cleaned = String(value || "").replace(/[^\d.]/g, "");
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : 0;
}

/** Parse the Monaqasat listing cards into rows. */
export function parseQatarListing(html) {
  const rows = [...html.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)];
  const tenders = [];
  const seen = new Set();

  for (const row of rows) {
    const block = row[0];
    if (!/custom-cards/.test(block)) continue;

    const header = block.match(/<div class="col-header">([\s\S]*?)<\/div>/i)?.[1] || "";
    const link = header.match(/<span class="card-title">\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;

    const href = link[1];
    const tenderId = href.match(/TenderDetails\/(\d+)/i)?.[1] || href;
    if (seen.has(tenderId)) continue;
    seen.add(tenderId);

    const ref = plain(header.match(/<span class="card-label">([\s\S]*?)<\/span>/i)?.[1]);
    const title = plain(link[2]);
    if (!title) continue;

    const closeDate = plain(block.match(/Close date<\/span>\s*<br\s*\/?>\s*<span>([^<]+)<\/span>/i)?.[1]);

    tenders.push({
      tenderId,
      ref,
      title,
      url: new URL(href, BASE).toString(),
      publishDate: cardValue(block, "Publish date"),
      sector: cardValue(block, "Requested Sector Type"),
      bond: cardValue(block, "Tender Bond (QAR)"),
      documents: cardValue(block, "Documents value (QR)"),
      ministry: cardValue(block, "Ministry"),
      type: cardValue(block, "Type"),
      closeDate,
    });
  }

  return tenders;
}

function mapQatarRow(row, nowIso) {
  const title = cleanText(row.title);
  const client = cleanText(row.ministry || "Government of Qatar");
  const sector = cleanText(row.sector || "");
  const type = cleanText(row.type || "Tender");
  const fit = classify({ title, activity: sector, client, method: type });

  return {
    id: `qatar:${row.tenderId}`,
    source: "qatar",
    sourceLabel: "Monaqasat",
    sourceCountry: "Qatar",
    ref: cleanText(row.ref || row.tenderId),
    title,
    client,
    branch: "",
    country: "Qatar",
    countryCode: "QA",
    region: "GCC",
    city: null,
    category: fit.category,
    sector: fit.sector,
    tags: fit.tags,
    description: "",
    summary: "",
    publishedAt: parseDate(row.publishDate),
    deadline: parseDate(row.closeDate),
    openingAt: null,
    tenderType: type,
    activity: sector,
    fees: {
      documents: numberFrom(row.documents),
      financial: numberFrom(row.bond),
    },
    currency: "QAR",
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
      tenderId: row.tenderId,
      announcementNumber: row.ref,
      sector,
      bond: row.bond,
      documents: row.documents,
    },
  };
}

/** Read the public Monaqasat listing (20 cards per page). */
export async function fetchQatar({ onProgress, maxPages = 3 } = {}) {
  onProgress?.({ message: "Reading Qatar Monaqasat tenders…" });
  const nowIso = new Date().toISOString();
  const seen = new Map();
  let pagesRead = 0;

  for (let page = 1; page <= maxPages; page += 1) {
    onProgress?.({
      message: `Reading Qatar Monaqasat — page ${page} (${seen.size} collected)`,
    });
    let html;
    try {
      html = await getText(`${LISTING}/${page}`, {
        timeout: 40000,
        retries: 1,
        headers: { Accept: "text/html,application/xhtml+xml" },
      });
    } catch {
      break;
    }

    const rows = parseQatarListing(html);
    pagesRead += 1;
    if (!rows.length) break;

    let added = 0;
    for (const row of rows) {
      const mapped = mapQatarRow(row, nowIso);
      if (mapped.deadline && new Date(mapped.deadline).getTime() < Date.now() - 86_400_000) continue;
      if (!seen.has(mapped.id)) {
        seen.set(mapped.id, mapped);
        added += 1;
      }
    }
    if (!added) break;
    await sleep(400);
  }

  const tenders = [...seen.values()];
  onProgress?.({ count: tenders.length });
  return { tenders, scanned: seen.size, pages: pagesRead };
}

/** Extract every HTML table on a Monaqasat detail page as {headers, rows}. */
function parseTables(html) {
  const tables = [];
  for (const match of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    const body = match[1];
    const headers = [...body.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((item) => plain(item[1]));
    const rows = [];
    for (const row of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => plain(cell[1]));
      if (cells.length) rows.push(cells);
    }
    if (headers.length || rows.length) tables.push({ headers, rows });
  }
  return tables;
}

function tableByName(tables, headerName) {
  return tables.find((table) => table.headers.some((header) => header.toLowerCase().includes(headerName.toLowerCase())));
}

/** Parse the Monaqasat detail page (scope, activities and special conditions). */
export async function enrichQatar(tender) {
  const tenderId = tender?.raw?.tenderId || tender?.id?.replace(/^qatar:/, "");
  if (!tenderId) return tender;

  let html;
  try {
    html = await getText(`${BASE}/TendersOnlineServices/TenderDetails/${encodeURIComponent(tenderId)}`, {
      timeout: 40000,
      retries: 1,
    });
  } catch {
    return tender;
  }

  const tables = parseTables(html);
  const main = tableByName(tables, "Tender number");
  const brief = tableByName(tables, "Brief Description");
  const activitiesTable = tableByName(tables, "Activity code");
  const conditionsTable = tables.find(
    (table) => table.headers.some((header) => header.toLowerCase() === "name") && table.headers.some((header) => header.toLowerCase() === "value")
  );

  const mainRow = main?.rows?.[0] || [];
  const mainMap = {};
  if (main) main.headers.forEach((header, index) => (mainMap[header] = mainRow[index] || ""));

  const briefRow = brief?.rows?.[0] || [];
  const briefMap = {};
  if (brief) brief.headers.forEach((header, index) => (briefMap[header] = briefRow[index] || ""));

  const activities = (activitiesTable?.rows || [])
    .map((row) => cleanText(row[1] || ""))
    .filter(Boolean);
  const conditions = (conditionsTable?.rows || [])
    .filter((row) => row[0] && row[1])
    .map((row) => `${cleanText(row[0])}: ${cleanText(row[1])}`);

  const subject = cleanText(mainMap["Subject"] || tender.title);
  const description = cleanText(
    [
      briefMap["Brief Description"] || "",
      activities.length ? `Activities: ${activities.join("; ")}` : "",
      conditions.length ? `Special conditions: ${conditions.slice(0, 12).join("; ")}` : "",
    ]
      .filter(Boolean)
      .join("\n")
  );

  const enriched = {
    ...tender,
    title: subject || tender.title,
    ref: cleanText(mainMap["Tender number"] || tender.ref),
    client: cleanText(mainMap["Ministry"] || tender.client),
    tenderType: cleanText(mainMap["Type"] || tender.tenderType),
    activity: cleanText(mainMap["Request Types"] || tender.activity),
    deadline: parseDate(mainMap["Closing Date"]) || tender.deadline,
    fees: {
      documents: numberFrom(mainMap["Documents value (QR)"] || tender.fees?.documents),
      financial: numberFrom(mainMap["Tender Bond"] || tender.fees?.financial),
    },
    description: truncate(description, 6000),
    summary: truncate(description, 260),
    contact: tender.contact || extractContact(plain(html), tender.client),
    detailAt: new Date().toISOString(),
  };

  if (description.length > 30) {
    const fit = classify({
      title: enriched.title,
      description,
      activity: enriched.activity,
      client: enriched.client,
      method: enriched.tenderType,
    });
    enriched.category = fit.category;
    enriched.sector = fit.sector;
    enriched.relevance = fit.score;
    enriched.fitReasons = fit.reasons;
    enriched.tags = fit.tags;
    enriched.engineering = fit.engineering;
  }

  return applyConstruction(enriched, plain(html));
}

export const qatarSource = {
  id: "qatar",
  name: "Monaqasat",
  country: "Qatar",
  description: "Qatar government tenders from the unified Monaqasat procurement portal",
  portal: "https://monaqasat.mof.gov.qa/",
};
