import { getText } from "../http.js";
import { classify, countryFromText } from "../classify.js";
import { cleanText, decodeEntities, parseDate, stripHtml, truncate, detectLanguage, extractBudget } from "../text.js";
import { applyConstruction } from "../construction.js";

const BASE = "https://ecepp.ebrd.com";
const LISTING = `${BASE}/delta/noticeSearchResults.html`;

function plain(html) {
  return cleanText(stripHtml(decodeEntities(html)));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function between(body, start, end) {
  const match = body.match(new RegExp(`${escapeRegExp(start)}\\s*:\\s*([\\s\\S]*?)\\s*${escapeRegExp(end)}\\s*:`, "i"));
  return match ? cleanText(match[1]) : "";
}

function findMeta(meta, pattern) {
  return meta
    .split(",")
    .map((item) => item.trim())
    .find((item) => pattern.test(item)) || "";
}

function pickClient(meta) {
  return (
    findMeta(meta, /ministry|bank|authority|corporation|agency|fund|institute|municipality|department|hospital|university/i) ||
    "EBRD-financed project"
  );
}

/** Parse the DataTables notice list. */
export function parseEbrdListing(html) {
  const table = html.match(/<table id="noticeResultsTable"[\s\S]*?<\/table>/i)?.[0] || "";
  const rows = [...table.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)];
  const notices = [];

  for (const row of rows) {
    const cells = [...row[0].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => plain(cell[1]));
    if (cells.length < 7) continue;

    const link = row[0].match(/<a\s+href="(viewNotice\.html\?displayNoticeId=(\d+))"[^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;

    notices.push({
      displayNoticeId: link[2],
      title: plain(link[3]),
      noticeType: cells[1] || "",
      exercise: cells[2] || "",
      published: cells[3] || "",
      closing: cells[4] || "",
      state: cells[5] || "",
      meta: cells[9] || "",
    });
  }

  return notices;
}

function mapEbrdRow(row, country, nowIso) {
  const title = cleanText(row.title);
  const client = cleanText(pickClient(row.meta));
  const activity = cleanText(findMeta(row.meta, /consultancy|works|goods/i) || row.noticeType || "Procurement");
  const method = cleanText(findMeta(row.meta, /tender|quotation|direct|invitation/i) || "");
  const fit = classify({ title, description: row.exercise, activity, client, method, extra: row.meta });

  return {
    id: `ebrd:${row.displayNoticeId}`,
    source: "ebrd",
    sourceLabel: "EBRD",
    sourceCountry: country.name,
    ref: row.displayNoticeId,
    title,
    client,
    branch: "",
    country: country.name,
    countryCode: country.code,
    region: country.region,
    city: null,
    category: fit.category,
    sector: fit.sector,
    tags: fit.tags,
    description: cleanText(row.exercise),
    summary: truncate(cleanText(row.exercise), 260),
    publishedAt: parseDate(row.published),
    deadline: parseDate(row.closing),
    openingAt: null,
    tenderType: cleanText(row.noticeType || "Notice"),
    activity,
    fees: null,
    currency: "EUR",
    budget: null,
    contact: null,
    url: `${BASE}/delta/viewNotice.html?displayNoticeId=${row.displayNoticeId}`,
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
      displayNoticeId: row.displayNoticeId,
      method,
      meta: row.meta,
      state: row.state,
    },
  };
}

/** Read open MENA notices from the EBRD project procurement listing. */
export async function fetchEbrd({ onProgress } = {}) {
  onProgress?.({ message: "Reading EBRD procurement notices…" });
  const html = await getText(LISTING, {
    timeout: 60000,
    retries: 1,
    headers: { Accept: "text/html,application/xhtml+xml" },
  });

  const notices = parseEbrdListing(html);
  const nowIso = new Date().toISOString();
  const tenders = [];

  for (const row of notices) {
    if (!row.title) continue;
    if (row.state && !/open/i.test(row.state)) continue;

    const haystack = `${row.meta} ${row.title}`;
    const country = countryFromText(haystack);
    if (!country) continue;

    const mapped = mapEbrdRow(row, country, nowIso);
    if (mapped.deadline && new Date(mapped.deadline).getTime() < Date.now() - 86_400_000) continue;
    tenders.push(mapped);
  }

  onProgress?.({ count: tenders.length });
  return { tenders, scanned: notices.length };
}

/** Parse an EBRD notice detail page. */
export async function enrichEbrd(tender) {
  const noticeId = tender?.raw?.displayNoticeId || tender?.id?.replace(/^ebrd:/, "");
  if (!noticeId) return tender;

  let html;
  try {
    html = await getText(`${BASE}/delta/viewNotice.html?displayNoticeId=${encodeURIComponent(noticeId)}`, {
      timeout: 45000,
      retries: 1,
    });
  } catch {
    return tender;
  }

  const body = plain(html);

  const projectName = between(body, "Project Name", "EBRD Project ID");
  const projectId = between(body, "EBRD Project ID", "Country");
  const countryName = between(body, "Country", "Client Name");
  const client = between(body, "Client Name", "ECEPP ID") || tender.client;
  const eceppId = between(body, "ECEPP ID", "Procurement Exercise Name");
  const exerciseName = between(body, "Procurement Exercise Name", "Procurement Exercise Description");
  const exerciseDescription = between(body, "Procurement Exercise Description", "Type of Procurement");
  const procurementType = between(body, "Type of Procurement", "Procurement Method");
  const method = between(body, "Procurement Method", "Business Sector");
  const sector = between(body, "Business Sector", "Notice Type");
  const noticeType = between(body, "Notice Type", "Publication Date") || tender.tenderType;
  const published = between(body, "Publication Date", "Issue Date");
  const issue = between(body, "Issue Date", "Closing Date");
  const closing = body.match(/Closing Date\s*:\s*([\s\S]*?)\s*Opportunity Status/i)?.[1] || "";
  const addressBlock = body.match(/4\. Client Address([\s\S]*?)(?:Access Opportunity|Terms and Conditions)/i)?.[1] || "";

  const email = addressBlock.match(/Email:\s*([^\s]+@[^\s]+)/i)?.[1] || body.match(/Email:\s*([^\s]+@[^\s]+)/i)?.[1] || "";
  const phone = addressBlock.match(/Tel\.?\s*([+\d\s()-]{6,})/i)?.[1] || "";

  const country = countryFromText(countryName || cleanText(exerciseName || tender.title) || tender.country) || null;
  const title = cleanText(exerciseName || tender.title);

  const description = truncate(
    cleanText(
      [
        exerciseDescription || exerciseName || title,
        projectName ? `Project: ${projectName}` : "",
        procurementType ? `Type: ${procurementType}` : "",
        method ? `Method: ${method}` : "",
        sector ? `Sector: ${sector}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    ),
    6000
  );

  const enriched = {
    ...tender,
    title: title || tender.title,
    ref: cleanText(eceppId || tender.ref),
    client: cleanText(client) || tender.client,
    country: country?.name || countryName || tender.country,
    countryCode: country?.code || tender.countryCode,
    region: country?.region || tender.region,
    tenderType: cleanText(noticeType),
    activity: cleanText(procurementType || tender.activity),
    description,
    summary: truncate(description, 260),
    publishedAt: parseDate(published) || parseDate(issue) || tender.publishedAt,
    deadline: parseDate(closing) || tender.deadline,
    contact: email || phone || cleanText(addressBlock)
      ? {
          name: "",
          title: "",
          organization: cleanText(client),
          email: cleanText(email),
          phone: cleanText(phone),
          address: truncate(cleanText(addressBlock), 400),
          country: country?.name || countryName || "",
        }
      : tender.contact,
    raw: {
      ...(tender.raw || {}),
      projectId: cleanText(projectId),
      method: cleanText(method),
      sector: cleanText(sector),
      exerciseName: cleanText(exerciseName),
    },
    detailAt: new Date().toISOString(),
  };

  if (description.length > 30) {
    const fit = classify({
      title: enriched.title,
      description,
      activity: enriched.activity,
      client: enriched.client,
      method: method || enriched.tenderType,
      extra: `${projectName} ${sector}`,
    });
    enriched.category = fit.category;
    enriched.sector = fit.sector;
    enriched.relevance = fit.score;
    enriched.fitReasons = fit.reasons;
    enriched.tags = fit.tags;
    enriched.engineering = fit.engineering;
  }

  enriched.budget = tender.budget ?? extractBudget(body, "EUR")?.value ?? null;
  enriched.estimatedValue = enriched.budget;
  return applyConstruction(enriched, body);
}

export const ebrdSource = {
  id: "ebrd",
  name: "EBRD",
  country: "MENA region",
  description: "Open procurement notices for EBRD-financed projects in Egypt, Jordan, Lebanon, Morocco, Tunisia and more",
  portal: "https://ecepp.ebrd.com/delta/noticeSearchResults.html",
};
