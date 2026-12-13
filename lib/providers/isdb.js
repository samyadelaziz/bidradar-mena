/**
 * IsDB — Islamic Development Bank project procurement.
 *
 * The IsDB publishes tenders for its 57 member countries on a public Drupal
 * site: expressions of interest, specific procurement notices, prequalification
 * notices and general procurement notices for consulting services, works and
 * goods. Each notice has a country, a submission deadline, a notice type, a
 * contact e-mail and terms-of-reference documents.
 */
import { request } from "../http.js";
import { countryFromText, classify } from "../classify.js";
import { cleanText, parseDate, stripHtml, truncate, detectLanguage } from "../text.js";

const BASE = "https://www.isdb.org";
const LIST = `${BASE}/project-procurement/tenders`;

const SKIP_TYPES = new Set(["contract-award", "cancelled", "debarred"]);

function firstMatch(text, regex) {
  const match = text.match(regex);
  return match ? cleanText(match[1]) : "";
}

function articleField(article, field) {
  return firstMatch(article, new RegExp(`field--name-field-${field}[^>]*>[\\s\\S]*?<div class="field--item">([\\s\\S]*?)<\\/div>`));
}

function timeField(html, field) {
  const match = html.match(
    new RegExp(`field--name-field-${field}[\\s\\S]*?<time[^>]*datetime="([^"]*)"[^>]*>([\\s\\S]*?)<\\/time>`)
  );
  if (!match) return "";
  // The public listing emits a placeholder `datetime="00Z"`; fall back to the
  // visible date text in that case. Detail pages carry a real ISO timestamp.
  return /^\d{4}-\d{2}-\d{2}/.test(match[1]) ? match[1] : cleanText(match[2]);
}

/** Parse one teaser article from the public list. */
function parseArticle(article) {
  const title = article.match(/<h2><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a><\/h2>/);
  if (!title) return null;
  const href = title[1];
  if (!href || href.startsWith("/project-procurement/fr/")) return null;

  const country = firstMatch(article, /field--name-field-world-country[^>]*>([\s\S]*?)<\/div>/);
  const closeAt = timeField(article, "close-date");
  const status = article.match(/field--name-field-tender-status[\s\S]*?slug-([a-z0-9-]+)["']/)?.[1] || "";
  const type = article.match(/field--name-field-tender-type[\s\S]*?slug-([a-z0-9-]+)["']/)?.[1] || "";
  const nid = article.match(/data-nid="(\d+)"/)?.[1] || "";

  return {
    nid,
    href,
    title: stripHtml(title[2]),
    country: stripHtml(country),
    closeAt,
    status,
    type,
  };
}

/** Read the detail page for the full description, contact and dates. */
async function readDetail(item) {
  try {
    const response = await request(`${BASE}${item.href}`, { timeout: 30000, retries: 1 });
    const html = response.text;

    const description = firstMatch(
      html,
      /field--name-field-description[\s\S]*?field--item">([\s\S]*?)<\/div>/
    );
    const noticeType = articleField(html, "notice-type");
    const tenderType = articleField(html, "tender-type");
    const email = articleField(html, "email");
    const issueAt = timeField(html, "issue-date");
    const closeAt = timeField(html, "close-date");
    const status = html.match(/field--name-field-tender-status[\s\S]*?slug-([a-z0-9-]+)["']/)?.[1] || "";

    return {
      description: stripHtml(description),
      noticeType,
      tenderType,
      email,
      issueAt,
      closeAt,
      status,
    };
  } catch {
    return null;
  }
}

function mapTender(item, detail, nowIso) {
  const country = countryFromText(item.country || "");
  if (!country) return null;
  if (SKIP_TYPES.has(item.type)) return null;
  if ((detail?.status || item.status) !== "active") return null;

  const deadline = parseDate(detail?.closeAt || item.closeAt);
  if (deadline && new Date(deadline).getTime() < Date.now() - 86_400_000) return null;

  const title = truncate(item.title, 240);
  if (!title) return null;

  const tenderType = detail?.tenderType || item.type?.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) || "Procurement notice";
  const noticeType = detail?.noticeType || "";
  const description = truncate(detail?.description || "", 6000);

  const fit = classify({
    title,
    description,
    activity: noticeType,
    client: "Islamic Development Bank",
    method: tenderType,
  });

  const summary = truncate(description, 280) || `${tenderType} — ${country.name}`;
  const ref = item.title.match(/^([A-Z]{2,}[A-Z0-9-]{2,})\s*-/)?.[1] || item.nid;

  return {
    id: `isdb:${item.nid || ref}`,
    source: "isdb",
    sourceLabel: "IsDB",
    sourceCountry: country.name,
    ref,
    title,
    client: "Islamic Development Bank",
    branch: "",
    country: country.name,
    countryCode: country.code,
    region: country.region,
    city: null,
    category: fit.category,
    sector: fit.sector,
    tags: fit.tags,
    description: truncate(
      [
        description,
        noticeType ? `Notice type: ${noticeType}` : "",
        `Tender type: ${tenderType}`,
        `Country: ${country.name}`,
      ]
        .filter(Boolean)
        .join("\n"),
      6000
    ),
    summary,
    publishedAt: parseDate(detail?.issueAt) || null,
    deadline,
    openingAt: null,
    tenderType,
    activity: noticeType,
    fees: null,
    currency: "USD",
    budget: null,
    contact: detail?.email
      ? { name: "", title: "", organization: "Islamic Development Bank", email: detail.email, phone: "", address: "", country: country.name }
      : null,
    project: null,
    url: `${BASE}${item.href}`,
    relevance: fit.score,
    fitReasons: fit.reasons,
    engineering: fit.engineering,
    language: detectLanguage(title),
    status: "open",
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
    detailAt: nowIso,
    detail: null,
    raw: { nid: item.nid, tenderType, noticeType },
  };
}

/** Read open IsDB tenders in the countries BidRadar covers. */
export async function fetchIsdb({ onProgress, maxPages = 6, detailBudget = 40 } = {}) {
  onProgress?.({ message: "Reading IsDB project procurement…" });
  const candidates = new Map();

  for (let page = 0; page < maxPages; page += 1) {
    let html;
    try {
      const response = await request(`${LIST}?page=${page}`, { timeout: 45000, retries: 1 });
      html = response.text;
    } catch {
      break;
    }

    const articles = [...html.matchAll(/<article[\s\S]*?<\/article>/g)].map((m) => m[0]);
    if (!articles.length) break;

    let added = 0;
    for (const raw of articles) {
      if (!/hreflang="en"/.test(raw)) continue;
      const item = parseArticle(raw);
      if (!item || !item.nid || candidates.has(item.nid)) continue;
      if (item.status !== "active" || SKIP_TYPES.has(item.type)) continue;
      if (!countryFromText(item.country || "")) continue;
      const close = parseDate(item.closeAt);
      if (close && new Date(close).getTime() < Date.now() - 86_400_000) continue;
      candidates.set(item.nid, item);
      added += 1;
    }

    onProgress?.({ message: `Reading IsDB — page ${page + 1} (${candidates.size} open notices)` });
    if (articles.length < 20) break;
  }

  const nowIso = new Date().toISOString();
  const tenders = [];
  let done = 0;
  for (const item of candidates.values()) {
    if (done >= detailBudget) break;
    const detail = await readDetail(item);
    const tender = mapTender(item, detail, nowIso);
    done += 1;
    if (tender) tenders.push(tender);
    if (done % 5 === 0) onProgress?.({ message: `Reading IsDB details — ${done}/${candidates.size}` });
  }

  tenders.sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0));
  onProgress?.({ count: tenders.length });
  return { tenders, scanned: candidates.size, pages: Math.min(maxPages, Math.ceil(candidates.size / 20) || 1) };
}

export const isdbSource = {
  id: "isdb",
  name: "IsDB project procurement",
  country: "IsDB member countries",
  flag: "ID",
  description: "Expressions of interest, specific procurement notices, prequalification and general procurement notices for Islamic Development Bank–financed projects in the Middle East, North Africa and Africa — including design review, supervision, feasibility and project-management consultancies.",
  portal: LIST,
  method: "Public tender listing and detail pages",
  frequency: "Every sync",
};
