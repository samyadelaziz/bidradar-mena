import { config } from "../config.js";
import { getJson, getText, sleep } from "../http.js";
import { classify } from "../classify.js";
import { applyConstruction } from "../construction.js";
import {
  cleanText,
  decodeEntities,
  normalize,
  parseDate,
  stripHtml,
  truncate,
  extractContact,
  extractBudget,
} from "../text.js";

const BASE = "https://tenders.etimad.sa";
const DETAILS = `${BASE}/Tender/DetailsForVisitor`;
const RELATIONS = `${BASE}/Tender/GetRelationsDetailsViewComponenet`;

const REGIONS = [
  ["منطقة الرياض", "Riyadh"],
  ["منطقة مكة المكرمة", "Makkah"],
  ["منطقة المدينة المنورة", "Madinah"],
  ["منطقة القصيم", "Qassim"],
  ["المنطقة الشرقية", "Eastern Province"],
  ["منطقة عسير", "Asir"],
  ["منطقة تبوك", "Tabuk"],
  ["منطقة حائل", "Hail"],
  ["منطقة الحدود الشمالية", "Northern Borders"],
  ["منطقة جازان", "Jazan"],
  ["منطقة نجران", "Najran"],
  ["منطقة الباحة", "Al Bahah"],
  ["منطقة الجوف", "Al Jouf"],
];

const TENDER_TYPES = {
  1: "Public tender",
  2: "Direct purchase",
  11: "Framework agreement",
  15: "Large companies tender",
};

const STATUS = {
  4: "Open for offers",
  15: "Awarded",
};

function tidy(value = "") {
  return cleanText(String(value).replace(/[•·|]+/g, " ").replace(/\s+/g, " ")).replace(/[•·|]+$/g, "").trim();
}

export function etimadDetailUrl(tenderIdString) {
  return `${DETAILS}?STenderId=${encodeURIComponent(String(tenderIdString || ""))}`;
}

function textOf(html) {
  return stripHtml(decodeEntities(html)).replace(/\s+/g, " ").trim();
}

function between(text, start, end) {
  const from = text.indexOf(start);
  if (from === -1) return "";
  const tail = text.slice(from + start.length);
  if (!end) return tail.slice(0, 900).trim();
  const to = tail.indexOf(end);
  return (to === -1 ? tail.slice(0, 900) : tail.slice(0, to)).trim();
}

/** Like between(), but stops at the first of several possible next labels. */
function untilAny(text, start, ends) {
  const from = text.indexOf(start);
  if (from === -1) return "";
  const tail = text.slice(from + start.length);
  let cut = tail.length;
  for (const end of ends) {
    const at = tail.indexOf(end);
    if (at !== -1 && at < cut) cut = at;
  }
  return tail.slice(0, cut).trim();
}

/** Read one page of the public Saudi Etimad visitor feed (JSON, no key needed). */
async function listingPage(page, publishWindow, category, activityId = null) {
  const url =
    `${BASE}/Tender/AllSupplierTendersForVisitorAsync` +
    `?PageSize=24&PageNumber=${page}&PublishDateId=${publishWindow}&TenderCategory=${category}` +
    (activityId ? `&TenderActivityId=${activityId}` : "");
  return getJson(url, {
    headers: { Accept: "application/json, text/plain, */*", "X-Requested-With": "XMLHttpRequest" },
    // Keep the paging loop moving: a stalled page should fail and retry quickly.
    timeout: Math.min(Math.max(config.requestTimeout, 20000), 30000),
    retries: 1,
  });
}

/**
 * Walk the listing in order (the portal requires sequential paging).
 * A 400 means it lost its place: restart from page 1 and keep what we have.
 */
export async function fetchListing({ publishWindow = 3, maxPages = 70, activityId = null, onProgress } = {}) {
  const byId = new Map();
  let page = 1;
  let restarts = 0;
  let totalCount = 0;
  let pagesRead = 0;

  while (page <= maxPages) {
    let payload;
    try {
      payload = await listingPage(page, publishWindow, 2, activityId);
    } catch (error) {
      if (restarts < 2) {
        restarts += 1;
        await sleep(4000);
        page = 1;
        continue;
      }
      onProgress?.({ warning: `Etimad paging stopped at page ${page}: ${error.message}` });
      break;
    }

    const rows = Array.isArray(payload?.data) ? payload.data : [];
    totalCount = Number(payload?.totalCount) || totalCount;
    pagesRead += 1;
    const before = byId.size;
    for (const row of rows) {
      if (!row || row.isUGRP) continue;
      byId.set(row.tenderId, row);
    }
    const added = byId.size - before;
    onProgress?.({
      page,
      pages: Math.min(maxPages, Math.ceil((totalCount || 1) / 24)),
      count: byId.size,
    });

    if (rows.length < 24) break;
    // The portal sometimes keeps serving pages past totalCount with repeats.
    // Stop as soon as a page adds nothing new instead of reading to maxPages.
    if (added === 0 && page > 2) break;
    page += 1;
    await sleep(850 + Math.round(Math.random() * 350));
  }

  return {
    rows: [...byId.values()],
    totalCount,
    pagesRead,
    restarts,
    truncated: page > maxPages,
  };
}

export function mapEtimadTender(row, nowIso = new Date().toISOString()) {
  const title = cleanText(row.tenderName || "");
  const activity = cleanText(row.tenderActivityName || "");
  const agency = cleanText(row.agencyName || "");
  const typeName = TENDER_TYPES[row.tenderTypeId] || cleanText(row.tenderTypeName || "Tender");
  const fit = classify({ title, activity, client: agency, method: typeName });

  const publishedAt = parseDate(row.submitionDate);
  const deadline = parseDate(row.lastOfferPresentationDate);
  const openingAt = parseDate(row.offersOpeningDate);

  return {
    id: `etimad:${row.tenderId}`,
    source: "etimad",
    sourceLabel: "Etimad",
    sourceCountry: "Saudi Arabia",
    ref: cleanText(row.referenceNumber || row.tenderNumber || ""),
    title,
    client: agency,
    branch: cleanText(row.branchName || ""),
    country: "Saudi Arabia",
    countryCode: "SA",
    region: null,
    city: null,
    category: fit.category,
    sector: fit.sector,
    tags: fit.tags,
    description: "",
    summary: "",
    publishedAt,
    deadline,
    openingAt,
    deadlineHijri: cleanText(row.lastOfferPresentationDateHijri || ""),
    publishedHijri: cleanText(row.submitionDateHijri || ""),
    tenderType: typeName,
    activity,
    fees: {
      documents: Number(row.condetionalBookletPrice) || 0,
      financial: Number(row.financialFees) || 0,
      purchase: Number(row.buyingCost) || 0,
      invitation: Number(row.invitationCost) || 0,
    },
    currency: "SAR",
    budget: null,
    contact: null,
    url: etimadDetailUrl(row.tenderIdString),
    relevance: fit.score,
    fitReasons: fit.reasons,
    engineering: fit.engineering,
    language: "ar",
    status: "open",
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
    detailAt: null,
    detail: null,
    raw: {
      tenderId: row.tenderId,
      tenderIdString: row.tenderIdString,
      tenderTypeId: row.tenderTypeId,
      tenderStatusId: row.tenderStatusId,
      remainingDays: row.remainingDays,
      remainingHours: row.remainingHours,
      remainingMins: row.remainingMins,
    },
  };
}

/** Fetch scope, duration and location details for one Etimad tender. */
export async function enrichEtimad(tender) {
  const idString = tender?.raw?.tenderIdString;
  if (!idString) return tender;

  const url = etimadDetailUrl(idString);
  const relationsUrl = `${RELATIONS}?tenderIdStr=${encodeURIComponent(idString)}`;

  let detailHtml = "";
  try {
    detailHtml = await getText(url, {
      timeout: Math.max(config.requestTimeout, 60000),
      retries: 1,
      headers: { Accept: "text/html,application/xhtml+xml" },
    });
  } catch {
    return tender;
  }

  const detailText = textOf(detailHtml);
  const purposeRaw = between(detailText, "الغرض من المنافسة", "قيمة وثائق المنافسة");
  // The panel renders a truncated preview and the full text. Keep the longest segment.
  const segments = purposeRaw
    .split(/\.{3}\s*عرض المزيد\s*\.{3}|\.{3}\s*عرض الأقل\s*\.{3}|عرض المزيد|عرض الأقل/)
    .map((part) => tidy(part))
    .filter((part) => part.length > 8);
  const purpose = segments.sort((a, b) => b.length - a.length)[0] || "";

  const duration = tidy(between(detailText, "مدة العقد", "هل التأمين"));
  const guarantee = tidy(between(detailText, "الضمان النهائي", "الرجوع"));
  const submission = tidy(
    untilAny(detailText, "طريقة تقديم العروض", [
      "مطلوب ضمان",
      "عنوان الضمان",
      "الضمان النهائي",
      "نوع الاتفاقية",
      "مدة الاتفاقية",
      "الجهات المستفيدة",
      "الرجوع",
    ])
  );
  const initialGuarantee = tidy(between(detailText, "مطلوب ضمان الإبتدائي", "عنوان الضمان"));

  let region = null;
  let city = null;
  let classification = "";
  let engineeringClassification = false;
  try {
    const relations = textOf(await getText(relationsUrl, { timeout: 30000, retries: 1 }));
    if (relations.includes("مكان التنفيذ")) {
      const executionPart = relations.split("مكان التنفيذ").slice(1).join(" ").split("التفاصيل")[0];
      let best = null;
      for (const [arabic, english] of REGIONS) {
        const index = executionPart.indexOf(arabic);
        if (index >= 0 && (!best || index < best.index)) best = { index, arabic, english };
      }
      if (best) {
        region = best.english;
        const after = executionPart
          .slice(best.index + best.arabic.length)
          .replace(/^[\s•·|]+/, "")
          .trim();
        const candidate = tidy(after.split(/[•·|]|منطقة |المنطقة /)[0]);
        if (candidate) city = candidate.split(/\s+/).slice(0, 4).join(" ");
      }
    } else if (relations.includes("خارج المملكة")) {
      region = "Outside Saudi Arabia";
    }

    classification = tidy(between(relations, "نشاط المنافسة", "تشمل المنافسة"));
    engineeringClassification = /الاستشارات الهندسية|المكاتب الاستشارية الهندسية/.test(classification);
  } catch {
    /* location is a nice-to-have */
  }

  const enriched = {
    ...tender,
    description: truncate(purpose || tender.title, 4000),
    summary: purpose ? truncate(purpose, 260) : tender.summary,
    region: region || tender.region,
    city: city || tender.city,
    detail: {
      contractDuration: duration.slice(0, 80) || null,
      guarantee: guarantee.slice(0, 80) || null,
      submissionMethod: submission.slice(0, 120) || null,
      initialGuarantee: initialGuarantee.slice(0, 80) || null,
      status: STATUS[tender.raw?.tenderStatusId] || null,
      classification: classification || null,
    },
    contact: tender.contact || extractContact(detailText, tender.client),
    budget: tender.budget ?? extractBudget(detailText, "SAR")?.value ?? null,
    estimatedValue: tender.budget ?? extractBudget(detailText, "SAR")?.value ?? null,
    detailAt: new Date().toISOString(),
  };

  // Re-score using the richer scope text.
  if ((purpose && purpose.length > tender.title.length + 20) || classification) {
    const fit = classify({
      title: tender.title,
      description: purpose,
      activity: tender.activity,
      client: tender.client,
      method: tender.tenderType,
      extra: classification,
    });
    enriched.category = fit.category;
    enriched.sector = fit.sector;
    enriched.relevance = fit.score;
    enriched.fitReasons = fit.reasons;
    enriched.tags = fit.tags;
    enriched.engineering = fit.engineering;
  }

  if (engineeringClassification) {
    enriched.relevance = Math.min(98, (enriched.relevance || 0) + 6);
    enriched.engineering = enriched.relevance >= 45;
    enriched.fitReasons = [...new Set([...(enriched.fitReasons || []), "Classified as engineering consultancy"])].slice(0, 7);
    enriched.tags = [...new Set([...(enriched.tags || []), "Eng. consultancy"])].slice(0, 6);
  }

  // "Administrative / financial / other consulting" is the catch-all Etimad
  // activity. When the title carries no engineering signal, an advisory-only
  // tender in that bucket is usually HR, governance or market research.
  const signalText = normalize(`${tender.title} ${tender.activity} ${purpose}`);
  const engineeringSignal = /هندس|engineering|مهندس/i.test(signalText);
  const nonEngineeringTitleSignal =
    !engineeringSignal &&
    /راس المال البشري|الموارد البشريه|اداره الازمات|استمراريه الاعمال|الحوكمه|الامتثال|grc|النظام الرقابي|التوظيف|الابتعاث/.test(
      normalize(`${tender.title} ${tender.activity}`)
    );
  const classificationText = normalize(classification || tender.activity);
  const nonEngineeringClassification =
    classificationText &&
    !engineeringClassification &&
    !engineeringSignal &&
    /الاستشارات الاداريه|الاستشارات الماليه|الانشطه الاستشاريه الاخري/.test(classificationText);

  if (
    nonEngineeringTitleSignal ||
    (nonEngineeringClassification &&
      (enriched.category === "Advisory & technical assistance" || enriched.category === "Inspection & QA"))
  ) {
    enriched.relevance = Math.min(enriched.relevance || 0, 42);
    enriched.engineering = false;
    enriched.fitReasons = [
      ...new Set([...(enriched.fitReasons || []), "Non-engineering advisory focus — lower fit"]),
    ].slice(0, 7);
  }

  return applyConstruction(enriched, detailText);
}

export const etimadSource = {
  id: "etimad",
  name: "Etimad",
  country: "Saudi Arabia",
  description: "Saudi government tenders — Etimad public visitor feed",
  portal: "https://tenders.etimad.sa/Tender/AllTendersForVisitor",
};
