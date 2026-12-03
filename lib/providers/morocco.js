import { getText } from "../http.js";
import { classify } from "../classify.js";
import { cleanText, decodeEntities, parseDate, stripHtml, truncate, detectLanguage } from "../text.js";
import { applyConstruction } from "../construction.js";

const BASE = "https://www.marchespublics.gov.ma";
const LISTING = `${BASE}/index.php?page=entreprise.EntrepriseAdvancedSearch&AllCons&EnCours&searchAnnCons`;

const FR_MONTHS = {
  jan: 1, janv: 1,
  fev: 2, fév: 2, fevr: 2, févr: 2,
  mar: 3, mars: 3,
  avr: 4,
  mai: 5,
  juin: 6,
  juil: 7,
  aou: 8, août: 8,
  sep: 9, sept: 9,
  oct: 10,
  nov: 11,
  dec: 12, déc: 12,
};

function plain(html) {
  return cleanText(stripHtml(decodeEntities(html)));
}

function numberFrom(value) {
  const cleaned = String(value || "")
    .replace(/\s/g, "")
    .replace(/\.(?=\d{3}\b)/g, "")
    .replace(",", ".")
    .replace(/[^\d.]/g, "");
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : 0;
}

/** Parse French dates such as "Mar 09 Fév 2027 10:30". */
export function parseFrenchDate(value) {
  const text = String(value || "");
  const match = text.match(/(\d{1,2})\s+([A-Za-zÀ-ÿ]{3,10})\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (match) {
    const key = match[2]
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const month = FR_MONTHS[key.slice(0, 4)] || FR_MONTHS[key.slice(0, 3)];
    if (month) {
      const date = new Date(
        Date.UTC(Number(match[3]), month - 1, Number(match[1]), Number(match[4] || 0), Number(match[5] || 0))
      );
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    }
  }
  return parseDate(text);
}

/** Parse the server-rendered Moroccan consultation cards. */
export function parseMoroccoListing(html) {
  const starts = [...html.matchAll(/<div class="contentColumn"/gi)].map((match) => match.index);
  const rows = [];
  const seen = new Set();

  for (let index = 0; index < starts.length; index += 1) {
    const block = html.slice(starts[index], starts[index + 1] ?? starts[index] + 60000);
    const url = block.match(/onclick='location\.href="([^"]+)"/i)?.[1];
    if (!url) continue;

    const ref = plain(block.match(/_referencem">([\s\S]*?)<\/span>/i)?.[1]);
    const title = plain(
      block.match(/p-objet[\s\S]*?<strong>[\s\S]*?Objet[\s\S]*?<\/strong>([\s\S]*?)<\/div>/i)?.[1]
    );
    if (!title) continue;

    const consultationId = url.match(/refConsultation=(\d+)/i)?.[1] || url;
    if (seen.has(consultationId)) continue;
    seen.add(consultationId);

    const client = plain(block.match(/Acheteur public\s*:\s*<\/strong>([\s\S]*?)<\/div>/i)?.[1]);
    const estimate = plain(block.match(/_estimationLabel[^>]*>([\s\S]*?)<\/span>/i)?.[1]);
    const caution = plain(block.match(/Caution provisoire[\s\S]*?<span class="estim-mad">([\s\S]*?)<\/span>/i)?.[1]);
    const deadlineDate = plain(
      block.match(/Date limite de remise des plis[\s\S]*?fa-calendar-o[^>]*><\/i>\s*<span[^>]*>([\s\S]*?)<\/span>/i)?.[1]
    );
    const deadlineTime = plain(block.match(/fa-clock-o[^>]*><\/i>\s*<span[^>]*>([\s\S]*?)<\/span>/i)?.[1]);
    const procedure = plain(block.match(/hotTender[\s\S]*?title="([^"]*)"/i)?.[1]);

    rows.push({
      consultationId,
      ref,
      title,
      client,
      estimate,
      caution,
      deadline: `${deadlineDate} ${deadlineTime}`.trim(),
      procedure,
      url: new URL(url, BASE).toString(),
    });
  }

  return rows;
}

function mapMoroccoRow(row, nowIso) {
  const title = cleanText(row.title);
  const client = cleanText(row.client || "Moroccan public buyer");
  const procedure = cleanText(row.procedure || "Appel d'offres");
  const fit = classify({ title, activity: procedure, client, method: procedure });

  return {
    id: `morocco:${row.consultationId}`,
    source: "morocco",
    sourceLabel: "Marches Publics",
    sourceCountry: "Morocco",
    ref: cleanText(row.ref || row.consultationId),
    title,
    client,
    branch: "",
    country: "Morocco",
    countryCode: "MA",
    region: "North Africa",
    city: null,
    category: fit.category,
    sector: fit.sector,
    tags: fit.tags,
    description: "",
    summary: "",
    publishedAt: null,
    deadline: parseFrenchDate(row.deadline),
    openingAt: null,
    tenderType: procedure,
    activity: procedure,
    fees: {
      documents: 0,
      financial: numberFrom(row.caution),
    },
    currency: "MAD",
    budget: numberFrom(row.estimate) || null,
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
      consultationId: row.consultationId,
      procedure,
      estimate: row.estimate,
      caution: row.caution,
    },
  };
}

/** Read the Moroccan public procurement listing (first page of open consultations). */
export async function fetchMorocco({ onProgress } = {}) {
  onProgress?.({ message: "Reading Morocco Marches Publics tenders…" });
  const html = await getText(LISTING, {
    timeout: 50000,
    retries: 1,
    headers: { Accept: "text/html,application/xhtml+xml" },
  });

  const rows = parseMoroccoListing(html);
  const nowIso = new Date().toISOString();
  const tenders = [];

  for (const row of rows) {
    const mapped = mapMoroccoRow(row, nowIso);
    if (mapped.deadline && new Date(mapped.deadline).getTime() < Date.now() - 86_400_000) continue;
    tenders.push(mapped);
  }

  onProgress?.({ count: tenders.length });
  return { tenders, scanned: rows.length };
}

/** Parse a Moroccan consultation detail page. */
export async function enrichMorocco(tender) {
  let html;
  try {
    html = await getText(tender.url, {
      timeout: 50000,
      retries: 1,
      headers: { Accept: "text/html,application/xhtml+xml" },
    });
  } catch {
    return tender;
  }

  const body = plain(html);
  const field = (start, end) => {
    const match = body.match(new RegExp(`${start}\\s*:\\s*([\\s\\S]*?)\\s*${end}\\s*:`, "i"));
    return match ? cleanText(match[1]) : "";
  };

  const ref = field("Référence", "Objet") || tender.ref;
  const title = field("Objet", "Date de mise en ligne") || tender.title;
  const published = field("Date de mise en ligne", "Date et heure limite de remise des plis");
  const deadline = field("Date et heure limite de remise des plis", "Modalités de réponse");
  const submission = field("Modalités de réponse", "Caution provisoire");
  const bond = field("Caution provisoire", "Acheteur public");
  const client = field("Acheteur public", "Type d'annonce") || tender.client;
  const noticeType = field("Type d'annonce", "Procédure");
  const procedure = field("Procédure", "Catégorie principale") || tender.tenderType;
  const category = field("Catégorie principale", "Lieu d'exécution");
  const estimate = body.match(/Estimation \(en Dhs TTC\)[^:]*:\s*([\d\s.,]+)/i)?.[1] || "";
  const withdrawal = field("Adresse de retrait des dossiers", "Adresse de dépôt des offres");
  const submissionAddress = field("Adresse de dépôt des offres", "Lieu d'ouverture des plis");
  const openingAddress = field("Lieu d'ouverture des plis", "Prix d'acquisition des plans");
  const plansPrice = body.match(/Prix d'acquisition des plans\s*:\s*([\d\s.,]+)/i)?.[1] || "";
  const contactBlock =
    body.match(/Contact Administratif\s*:\s*([\s\S]*?)\s*Vous ne pouvez pas signer/i)?.[1] || "";
  const location =
    plain(html.match(/panelBlocLieuxExec[\s\S]*?<strong>([\s\S]*?)<\/strong>/i)?.[1]) ||
    body.match(/Lieu d'exécution\s*:\s*([\s\S]*?)\s*(?:Estimation|Domaines)/i)?.[1] ||
    "";
  const domains =
    body.match(/Domaines d'activité\s*:\s*([\s\S]*?)\s*Adresse de retrait/i)?.[1] || "";

  const email = contactBlock.match(/[\w.+-]+@[\w.-]+\.[\w.]+/)?.[0] || "";
  const phone = contactBlock.match(/(?:\+?\d[\d\s().-]{6,})/)?.[0] || "";
  const contactName = cleanText(contactBlock.replace(email, "").replace(phone, "").replace(/\s+/g, " ")).slice(0, 120);

  const documents = [];
  for (const match of html.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const name = plain(match[2]);
    const href = match[1];
    if (!name || !/dossier de consultation|avis de publicit|cahier|pièce|piece/i.test(name)) continue;
    if (/^javascript:/i.test(href) || href === "#") continue;
    try {
      documents.push({ name, url: new URL(href, BASE).toString() });
    } catch {
      /* ignore malformed links */
    }
  }

  const description = truncate(
    cleanText(
      [
        title,
        category ? `Catégorie principale: ${category}` : "",
        location ? `Lieu d'exécution: ${cleanText(location)}` : "",
        domains ? `Domaines d'activité: ${cleanText(domains)}` : "",
        estimate ? `Estimation: ${estimate} MAD` : "",
        bond ? `Caution provisoire: ${bond}` : "",
        submission ? `Modalités de réponse: ${submission}` : "",
        withdrawal ? `Retrait des dossiers: ${withdrawal}` : "",
        submissionAddress ? `Dépôt des offres: ${submissionAddress}` : "",
        openingAddress ? `Ouverture des plis: ${openingAddress}` : "",
        plansPrice ? `Prix des plans: ${plansPrice} MAD` : "",
        contactBlock ? `Contact: ${contactBlock}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    ),
    6000
  );

  const enriched = {
    ...tender,
    ref: cleanText(ref),
    title: cleanText(title) || tender.title,
    client: cleanText(client) || tender.client,
    tenderType: cleanText(noticeType || procedure) || tender.tenderType,
    activity: cleanText(procedure) || tender.activity,
    categoryHint: cleanText(category),
    publishedAt: parseFrenchDate(published) || tender.publishedAt,
    deadline: parseFrenchDate(deadline) || tender.deadline,
    fees: {
      documents: numberFrom(plansPrice),
      financial: numberFrom(bond) || tender.fees?.financial || 0,
    },
    budget: numberFrom(estimate) || tender.budget,
    description,
    summary: truncate(description, 260),
    documents: documents.slice(0, 10),
    contact: email || phone || contactName
      ? {
          name: contactName,
          title: "",
          organization: cleanText(client) || tender.client,
          email: cleanText(email),
          phone: cleanText(phone),
          address: "",
          country: "Morocco",
        }
      : tender.contact,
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

  return applyConstruction(enriched, body);
}

export const moroccoSource = {
  id: "morocco",
  name: "Marches Publics",
  country: "Morocco",
  description: "Moroccan public consultations from the national Marches Publics portal",
  portal: "https://www.marchespublics.gov.ma/",
};
