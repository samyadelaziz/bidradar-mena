import { request } from "../http.js";
import { classify, countryByCode } from "../classify.js";
import { cleanText, parseDate, truncate, detectLanguage } from "../text.js";

const API = "https://api.ted.europa.eu/v3/notices/search";

/*
 * TED is the EU's official tendering gazette. EU delegations and development
 * agencies publish calls for consultancy, works supervision and studies for
 * projects in Africa and the Middle East here. The search API is public.
 */
const CPV_GROUPS = [
  "71000000", // architectural and engineering services
  "71200000", // architectural services
  "71300000", // engineering services
  "71500000", // construction-related services
  "71600000", // technical testing and analysis
  "71700000", // monitoring and control
  "73000000", // research and development
  "90700000", // environmental services
];

/** ISO2 codes used by BidRadar -> ISO3 codes used by TED. */
const ISO3_BY_ISO2 = {
  SA: "SAU", AE: "ARE", QA: "QAT", KW: "KWT", OM: "OMN", BH: "BHR",
  JO: "JOR", LB: "LBN", IQ: "IRQ", SY: "SYR", PS: "PSE", YE: "YEM",
  EG: "EGY", LY: "LBY", TN: "TUN", DZ: "DZA", MA: "MAR", TR: "TUR",
  DJ: "DJI", SD: "SDN", KM: "COM", MR: "MRT", SO: "SOM",
  NG: "NGA", GH: "GHA", SN: "SEN", ML: "MLI", NE: "NER", BF: "BFA",
  BJ: "BEN", TG: "TGO", CI: "CIV", SL: "SLE", LR: "LBR", GN: "GIN",
  GW: "GNB", GM: "GMB", CV: "CPV",
  KE: "KEN", TZ: "TZA", UG: "UGA", ET: "ETH", RW: "RWA", BI: "BDI",
  SS: "SSD", ER: "ERI", MG: "MDG", SC: "SYC", MU: "MUS", MZ: "MOZ",
  MW: "MWI", ZM: "ZMB", ZW: "ZWE",
  TD: "TCD", CM: "CMR", CF: "CAF", GA: "GAB", CG: "COG", CD: "COD",
  GQ: "GNQ", ST: "STP",
  ZA: "ZAF", BW: "BWA", NA: "NAM", LS: "LSO", SZ: "SWZ", AO: "AGO",
};

const ISO2_BY_ISO3 = new Map(Object.entries(ISO3_BY_ISO2).map(([iso2, iso3]) => [iso3, iso2]));
const PLACE_CODES = Object.values(ISO3_BY_ISO2);

const FIELDS = [
  "publication-number",
  "notice-title",
  "buyer-name",
  "publication-date",
  "place-of-performance",
  "notice-type",
  "classification-cpv",
  "contract-nature",
  "deadline-receipt-tender-date-lot",
  "deadline-receipt-tender-time-lot",
  "estimated-value-lot",
];

const TYPE_LABELS = {
  "cn-standard": "Contract notice",
  "cn-social": "Contract notice (social)",
  "cn-desg": "Design contest",
  "pin-only": "Prior information notice",
  "can-standard": "Contract award",
};

function pickLang(value, order = ["eng", "fra", "ara", "por", "spa"]) {
  if (!value) return "";
  if (typeof value === "string") return cleanText(value);
  for (const key of order) {
    const item = value[key];
    if (item) return cleanText(Array.isArray(item) ? item[0] : item);
  }
  for (const item of Object.values(value)) {
    if (item) return cleanText(Array.isArray(item) ? item[0] : item);
  }
  return "";
}

function first(value) {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

/** Remove TED's "Country – CPV category – " prefix from notice titles. */
function cleanTitle(title) {
  const text = cleanText(title);
  const match = text.match(/^([^–—]{2,48})\s[–—]\s([^–—]{2,90})\s[–—]\s([\s\S]+)$/);
  return match ? cleanText(match[3]) : text;
}

function countryFor(places) {
  const list = Array.isArray(places) ? places : [places];
  for (const place of list) {
    const code = String(place || "").toUpperCase();
    const iso2 = ISO2_BY_ISO3.get(code);
    if (!iso2) continue;
    const country = countryByCode(iso2);
    if (country) return country;
  }
  return null;
}

function mapNotice(notice, nowIso) {
  const country = countryFor(notice?.["place-of-performance"]);
  if (!country) return null;

  const pub = cleanText(notice?.["publication-number"] || "");
  if (!pub) return null;

  const noticeType = cleanText(notice?.["notice-type"] || "");
  if (!/^cn/i.test(noticeType)) return null;

  const rawTitle = pickLang(notice?.["notice-title"]) || "EU-funded procurement notice";
  const title = cleanTitle(rawTitle);
  const client = pickLang(notice?.["buyer-name"]) || "EU-funded contracting authority";
  const nature = cleanText(first(notice?.["contract-nature"]) || "");
  const activity = nature ? nature.charAt(0).toUpperCase() + nature.slice(1) : "Procurement";
  const cpvs = Array.isArray(notice?.["classification-cpv"]) ? notice["classification-cpv"] : [];

  const deadline = parseDate(first(notice?.["deadline-receipt-tender-date-lot"]));
  const values = (Array.isArray(notice?.["estimated-value-lot"])
    ? notice["estimated-value-lot"]
    : [notice?.["estimated-value-lot"]])
    .map((value) => Number(String(value || "").replace(/[^\d.]/g, "")))
    .filter((value) => Number.isFinite(value) && value > 0);

  const description = truncate(
    [
      title,
      cpvs.length ? `CPV: ${[...new Set(cpvs)].join(", ")}` : "",
      `Buyer: ${client}`,
      nature ? `Contract nature: ${activity}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    3000
  );

  const fit = classify({
    title,
    description,
    activity,
    client,
    method: TYPE_LABELS[noticeType] || noticeType,
  });

  return {
    id: `ted:${pub}`,
    source: "ted",
    sourceLabel: "TED / EU external",
    sourceCountry: country.name,
    ref: pub,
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
    description,
    summary: truncate(description, 260),
    publishedAt: parseDate(notice?.["publication-date"]),
    deadline,
    openingAt: null,
    tenderType: TYPE_LABELS[noticeType] || noticeType,
    activity,
    fees: null,
    currency: "EUR",
    budget: values.length ? Math.max(...values) : null,
    contact: null,
    url: `https://ted.europa.eu/en/notice/-/detail/${encodeURIComponent(pub)}`,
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
      publicationNumber: pub,
      noticeType,
      cpv: cpvs.slice(0, 8),
    },
  };
}

function dateWindow(days) {
  const date = new Date(Date.now() - days * 86_400_000);
  return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}${String(date.getUTCDate()).padStart(2, "0")}`;
}

/** Read recent EU-funded engineering and consultancy notices in target countries. */
export async function fetchTed({ onProgress, maxPages = 1, windowDays = 45 } = {}) {
  onProgress?.({ message: "Reading TED — EU external tenders…" });
  const nowIso = new Date().toISOString();
  const seen = new Map();
  let pagesRead = 0;
  let total = 0;

  const query =
    `place-of-performance IN (${PLACE_CODES.join(", ")}) ` +
    `AND classification-cpv IN (${CPV_GROUPS.join(", ")}) ` +
    `AND publication-date >= ${dateWindow(windowDays)}`;

  for (let page = 1; page <= maxPages; page += 1) {
    onProgress?.({
      message: `Reading TED — page ${page} (${seen.size} collected)`,
    });

    let payload;
    try {
      const response = await request(API, {
        method: "POST",
        body: JSON.stringify({ query, page, limit: 100, fields: FIELDS }),
        timeout: 60000,
        retries: 1,
        headers: { "Content-Type": "application/json", Accept: "application/json" },
      });
      payload = JSON.parse(response.text);
    } catch {
      break;
    }

    const notices = Array.isArray(payload?.notices) ? payload.notices : [];
    total = Number(payload?.totalNoticeCount) || total;
    pagesRead += 1;
    if (!notices.length) break;

    let added = 0;
    for (const notice of notices) {
      const mapped = mapNotice(notice, nowIso);
      if (!mapped) continue;
      if (mapped.deadline && new Date(mapped.deadline).getTime() < Date.now() - 86_400_000) continue;
      if (!seen.has(mapped.id)) {
        seen.set(mapped.id, mapped);
        added += 1;
      }
    }

    if (!added) break;
    if (notices.length < 100) break;
  }

  const tenders = [...seen.values()].sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0));
  onProgress?.({ count: tenders.length });
  return { tenders, scanned: total || seen.size, pages: pagesRead };
}

export const tedSource = {
  id: "ted",
  name: "TED — EU external tenders",
  country: "Africa & MENA",
  description: "EU-funded engineering, supervision and consultancy notices for projects in Africa and the Middle East",
  portal: "https://ted.europa.eu/en/",
};
