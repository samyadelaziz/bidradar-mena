import { getText, request, sleep } from "../http.js";
import { classify, countryFromText, COUNTRIES } from "../classify.js";
import { cleanText, decodeEntities, parseDate, stripHtml, truncate, detectLanguage, normalize, extractContact, extractBudget } from "../text.js";
import { applyConstruction } from "../construction.js";

const BASE = "https://www.ungm.org";
const LISTING = `${BASE}/Public/Notice`;
const SEARCH = `${BASE}/Public/Notice/Search`;
const PAGE_SIZE = 15;

function plain(html) {
  return cleanText(stripHtml(decodeEntities(html)));
}

/** Parse the first recognisable date in a label such as "20-Dec-2026 09:00". */
function dateFromText(value) {
  const text = String(value || "");
  const match = text.match(/(\d{1,2})[-\s/]([A-Za-z]{3,9}|\d{1,2})[-\s/](\d{4})/);
  if (!match) return parseDate(text);
  if (/^\d+$/.test(match[2])) return parseDate(`${match[1]}/${match[2]}/${match[3]}`);
  return parseDate(`${match[1]}-${match[2]}-${match[3]}`);
}

/** UNGM's country picker is rendered server-side; map labels to their ids. */
function parseCountryIds(html) {
  const select = html.match(/<select[^>]*id="selNoticeCountry"[\s\S]*?<\/select>/i)?.[0] || "";
  const map = new Map();
  for (const match of select.matchAll(/<option value="(\d+)"[^>]*>([^<]+)<\/option>/gi)) {
    const name = normalize(cleanText(match[2]));
    if (name) map.set(name, match[1]);
  }
  return map;
}

function selectedCountryIds(countryMap) {
  const ids = new Set();
  for (const country of COUNTRIES) {
    const labels = [country.name, ...(country.aliases || [])];
    for (const label of labels) {
      const key = normalize(cleanText(label));
      const id = key && countryMap.get(key);
      if (id) ids.add(id);
    }
  }
  return [...ids];
}

/** Parse the HTML fragment returned by /Public/Notice/Search. */
export function parseUngmSearch(html) {
  const rows = [...html.matchAll(/<div[^>]*data-noticeid="(\d+)"[^>]*>([\s\S]*?)(?=<div[^>]*data-noticeid="|$)/gi)];
  return rows.map(([, id, block]) => ({
    noticeId: id,
    title: plain(block.match(/class="ungm-title[^"]*"[^>]*>([\s\S]*?)<\/span>/i)?.[1]),
    deadline: plain(block.match(/class="tableCell resultInfo1 deadline"[^>]*>\s*<span>([\s\S]*?)<\/span>/i)?.[1]),
    published: plain(block.match(/class="tableCell resultInfo1 deadline"[\s\S]*?<\/div>\s*<div role="cell" class="tableCell">\s*<span>([\s\S]*?)<\/span>/i)?.[1]),
    agency: plain(block.match(/class="tableCell resultAgency"[^>]*>\s*<span>([\s\S]*?)<\/span>/i)?.[1]),
    noticeType: plain(block.match(/class="tableCell resultAgency"[\s\S]*?<\/div>\s*<div role="cell" class="tableCell">\s*<span><label[^>]*>([\s\S]*?)<\/label><\/span>/i)?.[1]),
    ref: plain(block.match(/data-description="Reference"[^>]*>\s*<span>([\s\S]*?)<\/span>/i)?.[1]),
    country: plain(block.match(/data-description="Reference"[\s\S]*?<\/div>\s*<div role="cell" class="tableCell">\s*<span>([\s\S]*?)<\/span>/i)?.[1]),
  }));
}

function mapUngmRow(row, nowIso) {
  const title = cleanText(row.title);
  const agency = cleanText(row.agency || "United Nations");
  const noticeType = cleanText(row.noticeType || "Procurement notice");
  const fit = classify({ title, activity: noticeType, client: agency, method: noticeType });
  const country = countryFromText(`${row.country} ${title}`);

  return {
    id: `ungm:${row.noticeId}`,
    source: "ungm",
    sourceLabel: "UNGM",
    sourceCountry: country?.name || "Regional",
    ref: cleanText(row.ref || row.noticeId),
    title,
    client: agency,
    branch: "",
    country: country?.name || "Regional",
    countryCode: country?.code || "INT",
    region: country?.region || "Other MENA",
    city: null,
    category: fit.category,
    sector: fit.sector,
    tags: fit.tags,
    description: "",
    summary: "",
    publishedAt: dateFromText(row.published),
    deadline: dateFromText(row.deadline),
    openingAt: null,
    tenderType: noticeType,
    activity: noticeType,
    fees: null,
    currency: "USD",
    budget: null,
    contact: null,
    url: `${BASE}/Public/Notice/${row.noticeId}`,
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
      noticeId: row.noticeId,
      agency,
      noticeType,
      countryLabel: cleanText(row.country || ""),
    },
  };
}

/** Read recent UNGM notices for MENA beneficiary countries. */
export async function fetchUngm({ onProgress, maxPages = 8, maxAgeDays = 30 } = {}) {
  onProgress?.({ message: "Opening UNGM procurement search…" });

  const landing = await request(LISTING, {
    timeout: 45000,
    retries: 1,
    headers: { Accept: "text/html,application/xhtml+xml" },
  });
  const token = landing.text.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/)?.[1];
  const cookies = (landing.headers["set-cookie"] || [])
    .map((cookie) => String(cookie).split(";")[0])
    .join("; ");
  if (!token) throw new Error("UNGM did not return a search token");

  const countryMap = parseCountryIds(landing.text);
  const countryIds = selectedCountryIds(countryMap);
  const countryFiltered = countryIds.length > 0;

  const seen = new Map();
  const nowIso = new Date().toISOString();
  let pagesRead = 0;

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    onProgress?.({
      message: `Reading UNGM notices — page ${pageIndex + 1} (${seen.size} collected)`,
    });
    const payload = {
      PageIndex: pageIndex,
      PageSize: PAGE_SIZE,
      Title: "",
      Description: "",
      Reference: "",
      PublishedFrom: "",
      PublishedTo: "",
      DeadlineFrom: "",
      DeadlineTo: "",
      Countries: countryIds,
      Agencies: [],
      UNSPSCs: [],
      NoticeTypes: [],
      SortField: "DatePublished",
      SortAscending: false,
      isPicker: false,
      IsSustainable: false,
      IsActive: true,
      NoticeDisplayType: null,
      NoticeSearchTotalLabelId: "noticeSearchTotal",
      TypeOfCompetitions: [],
    };

    const response = await request(SEARCH, {
      method: "POST",
      body: JSON.stringify(payload),
      timeout: 45000,
      retries: 1,
      headers: {
        "Content-Type": "application/json",
        RequestVerificationToken: token,
        Cookie: cookies,
      },
    });

    const rows = parseUngmSearch(response.text);
    pagesRead += 1;
    if (!rows.length) break;

    let oldest = null;
    for (const row of rows) {
      if (!row.noticeId || !row.title) continue;
      if (!countryFiltered && !countryFromText(`${row.country} ${row.title}`)) continue;
      const mapped = mapUngmRow(row, nowIso);
      if (mapped.deadline && new Date(mapped.deadline).getTime() < Date.now() - 86_400_000) continue;
      if (!seen.has(mapped.id)) seen.set(mapped.id, mapped);
      if (!oldest || (mapped.publishedAt && new Date(mapped.publishedAt) < new Date(oldest))) {
        oldest = mapped.publishedAt || oldest;
      }
    }

    if (rows.length < PAGE_SIZE) break;
    if (oldest && Date.now() - new Date(oldest).getTime() > maxAgeDays * 86_400_000) break;
    await sleep(350);
  }

  const tenders = [...seen.values()];
  onProgress?.({ count: tenders.length });
  return { tenders, scanned: seen.size, pages: pagesRead, countryFiltered };
}

/** Parse a UNGM notice detail page. */
export async function enrichUngm(tender) {
  const noticeId = tender?.raw?.noticeId || tender?.id?.replace(/^ungm:/, "");
  if (!noticeId) return tender;

  let html;
  try {
    html = await getText(`${BASE}/Public/Notice/${encodeURIComponent(noticeId)}`, {
      timeout: 40000,
      retries: 1,
    });
  } catch {
    return tender;
  }

  const body = plain(html);
  const anchor = body.indexOf("Reference:");
  const notice = anchor >= 0 ? body.slice(anchor) : body;

  const title = cleanText(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || tender.title);
  const ref = cleanText(notice.match(/Reference:\s*([\s\S]*?)\s*Beneficiary countries or territories:/i)?.[1] || tender.ref);
  const beneficiary = cleanText(notice.match(/Beneficiary countries or territories:\s*([\s\S]*?)\s*Registration level:/i)?.[1] || "");
  const published = notice.match(/Published on:\s*([\s\S]*?)\s*Deadline on:/i)?.[1] || "";
  const deadline = notice.match(/Deadline on:\s*([\s\S]*?)\s*(?:Description|Contacts|Links|UNSPSC codes)/i)?.[1] || "";
  const description = notice.match(/\bDescription\s+([\s\S]*?)\s+(?:Contacts|Links|UNSPSC codes)\b/i)?.[1] || "";
  const contacts = notice.match(/\bContacts\s+([\s\S]*?)\s+(?:Links|UNSPSC codes)\b/i)?.[1] || "";

  const email =
    contacts.match(/Email(?: address)?:\s*([^\s,;]+@[^\s,;]+)/i)?.[1] ||
    notice.match(/Email(?: address)?:\s*([^\s,;]+@[^\s,;]+)/i)?.[1] ||
    "";
  const phone =
    contacts.match(/Telephone(?: number)?:\s*([+\d\s()-]{6,})/i)?.[1] ||
    notice.match(/Telephone(?: number)?:\s*([+\d\s()-]{6,})/i)?.[1] ||
    "";
  const contactName = contacts.match(/Surname:\s*([^\n]+)/i)?.[1] || "";

  const country = countryFromText(beneficiary) || countryFromText(`${tender.country} ${title}`);

  const enriched = {
    ...tender,
    title: title || tender.title,
    ref: ref || tender.ref,
    client: tender.client || tender.raw?.agency || "United Nations",
    country: country?.name || tender.country,
    countryCode: country?.code || tender.countryCode,
    region: country?.region || tender.region,
    description: truncate(cleanText(description), 6000),
    summary: truncate(cleanText(description), 260),
    publishedAt: dateFromText(published) || tender.publishedAt,
    deadline: dateFromText(deadline) || tender.deadline,
    contact: email || phone || contactName
      ? {
          name: cleanText(contactName),
          title: "",
          organization: tender.client || tender.raw?.agency || "United Nations",
          email: cleanText(email),
          phone: cleanText(phone),
          address: "",
          country: country?.name || "",
        }
      : tender.contact,
    detailAt: new Date().toISOString(),
  };

  if (enriched.description && enriched.description.length > 40) {
    const fit = classify({
      title: enriched.title,
      description: enriched.description,
      activity: enriched.tenderType,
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

  enriched.budget = tender.budget ?? extractBudget(enriched.description || body, "USD")?.value ?? null;
  enriched.estimatedValue = enriched.budget;
  if (!enriched.contact) enriched.contact = extractContact(body, enriched.client);
  return applyConstruction(enriched, body);
}

export const ungmSource = {
  id: "ungm",
  name: "UNGM",
  country: "MENA region",
  description: "Procurement opportunities from UN agencies for MENA beneficiary countries",
  portal: "https://www.ungm.org/Public/Notice",
};
