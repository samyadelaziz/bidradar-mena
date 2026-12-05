import { getJson } from "../http.js";
import { classify } from "../classify.js";
import { cleanText, parseDate, truncate, detectLanguage } from "../text.js";

const BASE = "https://www.etenders.gov.za";
const LISTING = `${BASE}/Home/PaginatedTenderOpportunities`;
const DETAIL = `${BASE}/Home/tenderDetails`;

function numberFrom(value) {
  const number = Number(String(value || "").replace(/[^\d.]/g, ""));
  return Number.isFinite(number) ? number : 0;
}

function contactFrom(row) {
  const name = cleanText(row.contactPerson || "");
  const email = cleanText(row.email || "");
  const phone = cleanText(row.telephone || "");
  const address = cleanText(
    [row.streetname, row.surburb, row.town, row.code].filter(Boolean).join(", ")
  );
  if (!name && !email && !phone && !address) return null;
  return {
    name,
    title: "",
    organization: cleanText(row.organ_of_State || row.department || ""),
    email,
    phone,
    address: truncate(address, 300),
    country: "South Africa",
  };
}

function descriptionFrom(row) {
  const parts = [cleanText(row.description || "")];
  if (row.conditions && !/^n\/?a$/i.test(String(row.conditions))) {
    parts.push(`Conditions: ${cleanText(row.conditions)}`);
  }
  if (row.compulsory_briefing_session) {
    parts.push(`Compulsory briefing: ${cleanText(row.compulsory_briefing_session)}`);
  }
  if (row.briefingVenue) parts.push(`Briefing venue: ${cleanText(row.briefingVenue)}`);
  return truncate(parts.filter(Boolean).join("\n"), 6000);
}

function mapRow(row, nowIso) {
  const title = cleanText(row.description || row.tender_No || "South African tender");
  const client = cleanText(row.organ_of_State || row.department || "South African public body");
  const activity = cleanText(row.category || "");
  const description = descriptionFrom(row);
  const fit = classify({ title, description, activity, client, method: row.type || "" });

  return {
    id: `southafrica:${row.id}`,
    source: "southafrica",
    sourceLabel: "eTenders South Africa",
    sourceCountry: "South Africa",
    ref: cleanText(row.tender_No || row.id),
    title,
    client,
    branch: "",
    country: "South Africa",
    countryCode: "ZA",
    region: "Africa",
    city: cleanText(row.town || row.province || ""),
    category: fit.category,
    sector: fit.sector,
    tags: fit.tags,
    description,
    summary: truncate(description, 260),
    publishedAt: parseDate(row.date_Published),
    deadline: parseDate(row.closing_Date),
    openingAt: null,
    tenderType: cleanText(row.type || "Tender"),
    activity,
    fees: null,
    currency: "ZAR",
    budget: null,
    contact: contactFrom(row),
    // eTenders does not expose a stable public detail page; link to the official
    // advertised-tenders listing where the reference can be searched.
    url: `${BASE}/Home/opportunities?id=1`,
    relevance: fit.score,
    fitReasons: fit.reasons,
    engineering: fit.engineering,
    language: detectLanguage(description || title),
    status: "open",
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
    detailAt: null,
    detail: null,
    raw: {
      tenderId: row.id,
      tenderNo: cleanText(row.tender_No || ""),
      category: activity,
      province: cleanText(row.province || ""),
      validity: numberFrom(row.validity),
    },
  };
}

/** Read currently advertised tenders from the national eTenders portal. */
export async function fetchSouthAfrica({ onProgress, maxPages = 12 } = {}) {
  onProgress?.({ message: "Reading South Africa eTenders…" });
  const nowIso = new Date().toISOString();
  const seen = new Map();
  let pagesRead = 0;
  let total = 0;
  const length = 100;

  for (let page = 0; page < maxPages; page += 1) {
    onProgress?.({
      message: `Reading South Africa eTenders — page ${page + 1} (${seen.size} collected)`,
    });

    let payload;
    try {
      const params = new URLSearchParams({
        draw: String(page + 1),
        start: String(page * length),
        length: String(length),
        status: "1",
      });
      payload = await getJson(`${LISTING}?${params.toString()}`, {
        timeout: 60000,
        retries: 1,
        headers: { Accept: "application/json" },
      });
    } catch {
      break;
    }

    const rows = Array.isArray(payload?.data) ? payload.data : [];
    total = Number(payload?.recordsTotal) || total;
    pagesRead += 1;
    if (!rows.length) break;

    let added = 0;
    for (const row of rows) {
      if (!row?.id) continue;
      const mapped = mapRow(row, nowIso);
      // The national feed carries every commodity; keep the engineering and
      // construction-services notices and drop unrelated supplies.
      if ((mapped.relevance || 0) < 40 && !mapped.engineering) continue;
      if (mapped.deadline && new Date(mapped.deadline).getTime() < Date.now() - 86_400_000) continue;
      if (!seen.has(mapped.id)) {
        seen.set(mapped.id, mapped);
        added += 1;
      }
    }

    if (!added) break;
    if (total && (page + 1) * length >= total) break;
  }

  const tenders = [...seen.values()];
  onProgress?.({ count: tenders.length });
  return { tenders, scanned: total || seen.size, pages: pagesRead };
}

/** Pull the delivery address and department from the eTenders detail JSON. */
export async function enrichSouthAfrica(tender) {
  const id = tender?.raw?.tenderId || tender?.id?.replace(/^southafrica:/, "");
  if (!id) return tender;

  let payload;
  try {
    payload = await getJson(`${DETAIL}?ID=${encodeURIComponent(id)}`, {
      timeout: 30000,
      retries: 1,
      headers: { Accept: "application/json" },
    });
  } catch {
    return tender;
  }

  const row = Array.isArray(payload) ? payload[0] : payload;
  if (!row) return tender;

  const delivery = cleanText(row.delivery || "");
  const description = truncate(
    [tender.description, delivery ? `Delivery: ${delivery}` : ""].filter(Boolean).join("\n"),
    6000
  );

  return {
    ...tender,
    client: cleanText(row.department || tender.client),
    city: cleanText(row.province || tender.city),
    description,
    summary: truncate(description, 260),
    contact: contactFrom({ ...row, organ_of_State: row.department || tender.client }) || tender.contact,
    detailAt: new Date().toISOString(),
    raw: {
      ...(tender.raw || {}),
      delivery,
      province: cleanText(row.province || ""),
    },
  };
}

export const southAfricaSource = {
  id: "southafrica",
  name: "eTenders South Africa",
  country: "South Africa",
  description: "Currently advertised national, provincial and municipal tenders from South Africa's eTenders portal",
  portal: `${BASE}/Home/opportunities?id=1`,
};
