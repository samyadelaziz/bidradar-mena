/**
 * World Bank project pipeline — newly approved development projects across the
 * Middle East, North Africa and Africa, with full project detail: country,
 * sector, status, total commitment, approval/closing dates, borrower, the
 * implementing agency, the project development objective and the official link.
 *
 * This is a *projects* feed (what is being financed and built), complementing the
 * procurement-notice feeds (what is being bought today). It is read from the
 * same public World Bank search API that powers the procurement provider.
 */
import { getJson } from "../http.js";
import { COUNTRIES, countryFromText, countryByCode, classify, fitLabel } from "../classify.js";
import { cleanText, truncate, parseDate } from "../text.js";

const API = "https://search.worldbank.org/api/v2/projects";

const FIELDS = [
  "id", "project_name", "countryshortname", "countrycode", "totalamt",
  "boardapprovaldate", "closingdate", "status", "projectstatusdisplay", "url",
  "borrower", "impagency", "regionname", "pdo", "project_abstract",
  "lendprojectcost", "grantamt", "ibrdcommamt", "idacommamt", "prodlinetext",
].join(",");

const RECENT_YEARS = 6;
const MAX_PROJECTS = 1200;
const PAGE_SIZE = 1000;
const MAX_PAGES = 2;

/** The abstract arrives as a string, an array, or `{ "cdata!": "…" }`. */
function abstractText(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(abstractText).filter(Boolean).join("\n\n");
  if (typeof value === "object") {
    if (value["cdata!"] !== undefined) return String(value["cdata!"]);
    return Object.values(value).map(abstractText).filter(Boolean).join(" ");
  }
  return "";
}

function toAmount(value) {
  const n = Number(String(value ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function firstCode(value) {
  if (Array.isArray(value)) return value[0] || "";
  return typeof value === "string" ? value.split(/[;,]/)[0].trim() : "";
}

/** The closing date arrives as US `MM/DD/YYYY`; parseDate expects `DD/MM/YYYY`. */
function parseClosing(value) {
  const text = String(value || "").trim();
  const m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) {
    const d = new Date(Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2])));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return parseDate(text);
}

function normaliseProject(row) {
  if (!row?.id) return null;
  const country = countryFromText(row.countryshortname || "") || countryByCode(firstCode(row.countrycode));
  if (!country) return null;

  const approvedAt = parseDate(row.boardapprovaldate);
  if (!approvedAt) return null;

  const title = cleanText(row.project_name || "");
  if (!title) return null;

  const pdo = abstractText(row.pdo);
  const abstract = abstractText(row.project_abstract);
  const fullText = truncate(`${pdo} ${abstract}`.trim(), 4000);
  const description = truncate(pdo || abstract || "", 4000);

  const fit = classify({ title, description: fullText || title });
  const budget = toAmount(row.totalamt) ?? toAmount(row.lendprojectcost) ?? toAmount(row.ibrdcommamt) ?? null;

  return {
    id: `worldbank-project:${row.id}`,
    projectId: row.id,
    source: "worldbank",
    sourceLabel: "World Bank",
    title,
    country: country.name,
    countryCode: country.code,
    region: country.region,
    status: cleanText(row.status || row.projectstatusdisplay || ""),
    financing: cleanText(row.prodlinetext || ""),
    sector: fit.sector,
    category: fit.category,
    relevance: fit.score,
    fitLabel: fitLabel(fit.score),
    fitReasons: fit.reasons,
    tags: fit.tags,
    summary: truncate(description || abstract || "", 320),
    description,
    budget,
    currency: "USD",
    approvedAt,
    closingAt: parseClosing(row.closingdate),
    borrower: cleanText(row.borrower || ""),
    implementingAgency: cleanText(row.impagency || ""),
    url: cleanText(row.url || `https://projects.worldbank.org/en/projects-operations/project-detail/${row.id}`),
    // `publishedAt` lets the projects view share the same "newest" semantics.
    publishedAt: approvedAt,
  };
}

/** Pull the newest approved projects for every country BidRadar covers. */
export async function fetchProjects({ onProgress } = {}) {
  const countryCodes = COUNTRIES.map((c) => c.code).join("|");

  onProgress?.({ message: "Reading World Bank project pipeline…" });

  const byId = new Map();
  let scanned = 0;
  let total = 0;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({
      format: "json",
      rows: String(PAGE_SIZE),
      os: String(page * PAGE_SIZE),
      fl: FIELDS,
      countrycode: countryCodes,
    });

    const payload = await getJson(`${API}?${params.toString()}`, {
      timeout: 120000,
      retries: 2,
    });

    const rows = payload?.projects ? Object.values(payload.projects) : [];
    if (!rows.length) break;
    scanned += rows.length;
    total = Number(payload?.total) || total;

    for (const row of rows) {
      if (!row?.id || byId.has(row.id)) continue;
      const project = normaliseProject(row);
      if (project) byId.set(row.id, project);
    }

    onProgress?.({ message: `Reading World Bank project pipeline… ${scanned} records`, scanned });

    // The API is sorted newest first; a short page means we are at the end.
    if (rows.length < PAGE_SIZE) break;
  }

  const all = [...byId.values()].sort((a, b) => new Date(b.approvedAt) - new Date(a.approvedAt));

  // Anchor the "recent" window to the newest record rather than the wall clock so
  // a stale upstream cache still yields a useful, self-consistent set.
  const newest = all[0] ? new Date(all[0].approvedAt).getTime() : Date.now();
  const cutoff = newest - RECENT_YEARS * 365 * 86_400_000;
  const projects = all
    .filter((p) => new Date(p.approvedAt).getTime() >= cutoff)
    .slice(0, MAX_PROJECTS);

  onProgress?.({ count: projects.length, total: total || scanned });
  return {
    projects,
    scanned,
    total: total || scanned,
    newest: all[0]?.approvedAt || null,
  };
}

export const projectsSource = {
  id: "projects",
  name: "World Bank projects",
  country: "MENA & Africa",
  flag: "WB",
  description: "Newly approved World Bank–financed projects across the Middle East, North Africa and Africa, with sector, commitment, borrower, implementing agency and the official project page.",
  portal: "https://projects.worldbank.org/en/projects-operations/projects-list",
  method: "World Bank open projects API",
  frequency: "Every sync",
};
