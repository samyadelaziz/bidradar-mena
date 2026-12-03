import { getText } from "../http.js";
import { classify, countryFromText } from "../classify.js";
import { cleanText, decodeEntities, parseDate, stripHtml, truncate, detectLanguage, extractContact } from "../text.js";
import { applyConstruction } from "../construction.js";

const BASE = "https://procurement-notices.undp.org";
const LISTING = `${BASE}/`;

function plain(html) {
  return cleanText(stripHtml(decodeEntities(html)));
}

/** Parse the server-rendered UNDP procurement table into rows. */
export function parseUndpListing(html) {
  const rows = [];
  const anchorRe =
    /<a\s+href="(view_notice\.cfm\?notice_id=(\d+))"[^>]*class="[^"]*vacanciesTableLink[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = anchorRe.exec(html))) {
    const noticeId = match[2];
    const block = match[3];
    const spans = [...block.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/gi)].map((m) => plain(m[1]));
    if (spans.length < 4) continue;
    rows.push({
      noticeId,
      title: spans[0] || "",
      ref: spans[1] || noticeId,
      office: spans[2] || "",
      process: spans[3] || "",
      deadline: spans[4] || "",
      posted: spans[5] || "",
      url: `${BASE}/${match[1]}`,
    });
  }

  // Deduplicate by notice id (the table can contain nested markup).
  const seen = new Map();
  for (const row of rows) seen.set(row.noticeId, row);
  return [...seen.values()];
}

function mapUndpRow(row, country, nowIso) {
  const title = cleanText(row.title);
  const deadline = parseDate(row.deadline);
  const publishedAt = parseDate(row.posted);
  const fit = classify({
    title,
    activity: row.process,
    client: row.office,
    method: row.process,
  });

  return {
    id: `undp:${row.noticeId}`,
    source: "undp",
    sourceLabel: "UNDP / UN agencies",
    sourceCountry: country.name,
    ref: cleanText(row.ref || row.noticeId),
    title,
    client: cleanText(row.office || "United Nations"),
    branch: "",
    country: country.name,
    countryCode: country.code,
    region: null,
    city: null,
    category: fit.category,
    sector: fit.sector,
    tags: fit.tags,
    description: "",
    summary: "",
    publishedAt,
    deadline,
    openingAt: null,
    tenderType: cleanText(row.process || "Procurement notice"),
    activity: cleanText(row.process || ""),
    fees: null,
    currency: "USD",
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
    raw: { noticeId: row.noticeId },
  };
}

/** Read the UNDP procurement notice listing and keep MENA offices. */
export async function fetchUndp({ onProgress } = {}) {
  onProgress?.({ message: "Reading UNDP procurement notices…" });
  const html = await getText(LISTING, {
    timeout: 60000,
    retries: 1,
    headers: { Accept: "text/html,application/xhtml+xml" },
  });

  const rows = parseUndpListing(html);
  const nowIso = new Date().toISOString();
  const tenders = [];
  let mena = 0;

  for (const row of rows) {
    const country = countryFromText(`${row.office} ${row.title}`);
    if (!country) continue;
    mena += 1;
    if (!row.title) continue;
    const deadline = parseDate(row.deadline);
    if (deadline && new Date(deadline).getTime() < Date.now() - 86_400_000) continue;
    tenders.push(mapUndpRow(row, country, nowIso));
  }

  onProgress?.({ count: tenders.length, total: rows.length });
  return { tenders, scanned: rows.length, mena };
}

/** Parse the "Overview" block of a UNDP notice detail page. */
export async function enrichUndp(tender) {
  const noticeId = tender?.raw?.noticeId || tender?.ref;
  if (!noticeId) return tender;

  let html;
  try {
    html = await getText(`${BASE}/view_notice.cfm?notice_id=${encodeURIComponent(noticeId)}`, {
      timeout: 30000,
      retries: 1,
    });
  } catch {
    return tender;
  }

  // The detail page has stable metadata blocks: <h6>Label</h6><p>Value</p>.
  const meta = {};
  for (const match of html.matchAll(
    /<div class="postMetadata__category">\s*<h6>([\s\S]*?)<\/h6>\s*<p>([\s\S]*?)<\/p>/gi
  )) {
    meta[plain(match[1]).toLowerCase()] = plain(match[2]);
  }

  const overviewHtml = html.match(/<h2>\s*Overview\s*<\/h2>([\s\S]*?)(?=<div class="cell|<footer|<\/main)/i)?.[1] || "";
  const overview = plain(overviewHtml);

  const docs = [];
  const documentsHtml = html.match(/<h2>\s*Documents\s*<\/h2>([\s\S]*?)(?=<div class="cell|<footer|<\/main)/i)?.[1] || "";
  for (const link of documentsHtml.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = link[1].startsWith("http") ? link[1] : `${BASE}/${link[1].replace(/^\/+/, "")}`;
    docs.push({ name: plain(link[2]), url: href });
  }

  const office = meta.office || "";
  const process = meta["procurement process"] || "";
  const deadline = meta.deadline || meta["deadline"];

  const enriched = {
    ...tender,
    description: truncate(overview || tender.title, 6000),
    summary: overview ? truncate(overview, 260) : tender.summary,
    client: cleanText(office || tender.client),
    tenderType: cleanText(process || tender.tenderType),
    deadline: parseDate(deadline) || tender.deadline,
    publishedAt: parseDate(meta["published on"]) || tender.publishedAt,
    documents: docs.slice(0, 10),
    contact: tender.contact || extractContact(overview || tender.title, office || tender.client),
    detailAt: new Date().toISOString(),
  };

  if (overview && overview.length > 40) {
    const fit = classify({
      title: tender.title,
      description: overview,
      client: office || tender.client,
      method: process || tender.tenderType,
    });
    enriched.category = fit.category;
    enriched.sector = fit.sector;
    enriched.relevance = fit.score;
    enriched.fitReasons = fit.reasons;
    enriched.tags = fit.tags;
    enriched.engineering = fit.engineering;
  }

  return applyConstruction(enriched, overview || tender.title);
}

export const undpSource = {
  id: "undp",
  name: "UNDP / UN agencies",
  country: "MENA offices",
  description: "Consultancy and technical-assistance notices from UNDP and UN agencies",
  portal: "https://procurement-notices.undp.org/",
};
