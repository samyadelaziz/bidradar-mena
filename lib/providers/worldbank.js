import { config } from "../config.js";
import { getJson } from "../http.js";
import { classify, countryFromText } from "../classify.js";
import { cleanText, parseDate, stripHtml, truncate, detectLanguage } from "../text.js";

const API = "https://search.worldbank.org/api/v2/procnotices";

const FIELDS = [
  "id", "notice_type", "noticedate", "notice_status", "notice_lang_code", "notice_lang_name",
  "submission_deadline_date", "submission_deadline_time",
  "project_id", "project_name", "project_ctry_code", "project_ctry_name", "regionname",
  "agency_name", "bid_reference_no", "bid_currency_code", "bid_estimate_amount",
  "bid_description", "procurement_group_desc", "procurement_method_name",
  "contact_name", "contact_job_title", "contact_organization", "contact_email",
  "contact_phone_no", "contact_address", "contact_ctry_name",
  "notice_text", "noticetitle", "sector", "procurement_major_sector_name",
].join(",");

function noticeUrl(id) {
  return `https://projects.worldbank.org/en/projects-operations/procurement-detail/${encodeURIComponent(id)}`;
}

function sectorText(sector) {
  if (!sector) return "";
  if (Array.isArray(sector)) return sector.map((s) => s?.sector_description || "").filter(Boolean).join("; ");
  return String(sector);
}

function parseWbRows(payload, nowIso) {
  const rows = Array.isArray(payload?.procnotices) ? payload.procnotices : [];
  const tenders = [];

  for (const row of rows) {
    if (!row?.id) continue;
    if ((row.notice_type || "").toLowerCase() === "contract award") continue;

    const country = countryFromText(row.project_ctry_name || "");
    if (!country) continue;

    const deadline = parseDate(row.submission_deadline_date);
    const publishedAt = parseDate(row.noticedate);
    if (deadline && new Date(deadline).getTime() < Date.now() - 86_400_000) continue;

    const title = cleanText(row.noticetitle || row.bid_description || row.project_name || "World Bank procurement notice");
    const description = truncate(stripHtml(row.notice_text || ""), 6000);
    const client = cleanText(row.agency_name || row.contact_organization || row.project_name || "");
    const method = cleanText(row.procurement_method_name || "");
    const wbSector = cleanText(row.procurement_major_sector_name || sectorText(row.sector));

    const fit = classify({
      title,
      description: `${cleanText(row.bid_description || "")} ${wbSector}`.slice(0, 900),
      activity: wbSector,
      client,
      method,
    });

    const contactName = cleanText(row.contact_name || "");
    const contactEmail = cleanText(row.contact_email || "");
    const contactPhone = cleanText(row.contact_phone_no || "");
    const contactAddress = cleanText(row.contact_address || "");

    tenders.push({
      id: `worldbank:${row.id}`,
      source: "worldbank",
      sourceLabel: "World Bank",
      sourceCountry: country.name,
      ref: cleanText(row.bid_reference_no || row.project_id || row.id),
      title,
      client,
      branch: cleanText(row.contact_job_title || ""),
      country: country.name,
      countryCode: country.code,
      region: row.regionname === "Mid East,North Africa,Afg,Pak" ? "Middle East & North Africa" : cleanText(row.regionname || ""),
      city: null,
      category: fit.category,
      sector: fit.sector,
      tags: fit.tags,
      description,
      summary: cleanText(row.bid_description || "").slice(0, 300),
      publishedAt,
      deadline,
      openingAt: null,
      tenderType: method || cleanText(row.notice_type || "Notice"),
      activity: wbSector,
      fees: null,
      currency: cleanText(row.bid_currency_code || "USD") || "USD",
      budget: Number(row.bid_estimate_amount) > 0 ? Number(row.bid_estimate_amount) : null,
      contact: contactName || contactEmail || contactPhone || contactAddress
        ? {
            name: contactName,
            title: cleanText(row.contact_job_title || ""),
            organization: cleanText(row.contact_organization || row.agency_name || ""),
            email: contactEmail,
            phone: contactPhone,
            address: contactAddress,
            country: cleanText(row.contact_ctry_name || ""),
          }
        : null,
      project: {
        id: cleanText(row.project_id || ""),
        name: cleanText(row.project_name || ""),
      },
      url: noticeUrl(row.id),
      relevance: fit.score,
      fitReasons: fit.reasons,
      engineering: fit.engineering,
      language: detectLanguage(description || title),
      status: "open",
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
      detailAt: nowIso,
      detail: null,
      raw: { wbId: row.id, noticeType: cleanText(row.notice_type || "") },
    });
  }

  return tenders;
}

/** Pull recent consulting-services notices funded by the World Bank in MENA. */
export async function fetchWorldBank({ onProgress } = {}) {
  const params = new URLSearchParams({
    format: "json",
    rows: String(config.wbRows),
    os: "0",
    fl: FIELDS,
    procurement_group_desc: "Consultant Services",
  });
  const url = `${API}?${params.toString()}`;
  onProgress?.({ message: "Reading World Bank consulting notices…" });

  const payload = await getJson(url, {
    timeout: Math.max(config.requestTimeout, 90000),
    retries: 2,
  });

  const nowIso = new Date().toISOString();
  const tenders = parseWbRows(payload, nowIso);
  onProgress?.({ count: tenders.length, total: Number(payload.total) || tenders.length });
  return {
    tenders,
    scanned: Array.isArray(payload?.procnotices) ? payload.procnotices.length : 0,
    total: Number(payload?.total) || 0,
  };
}

export const worldBankSource = {
  id: "worldbank",
  name: "World Bank",
  country: "MENA region",
  description: "Consulting-services notices on World Bank–financed projects in MENA",
  portal: "https://projects.worldbank.org/en/projects-operations/procurement",
};
