/**
 * Construction- and engineering-consulting fields.
 *
 * These are additive, nullable fields layered on top of the base tender schema.
 * Nothing is invented: a field is only filled when the source publishes it or
 * it can be read from the notice text. Missing data stays null.
 */

export const CONSTRUCTION_FIELDS = [
  // scope & deliverables
  "scope",
  "deliverables",
  "designScope",
  "supervisionScope",
  "constructionScope",
  "pmcScope",
  "hse",
  "qaqc",
  // contract
  "contractType",
  "procurementMethod",
  "procurementStage",
  "tenderType",
  "activity",
  "sector",
  "category",
  "lot",
  "numberOfLots",
  "contractDuration",
  "startDate",
  "endDate",
  "contractStartDate",
  "contractEndDate",
  "warranty",
  "defectsLiabilityPeriod",
  "retention",
  // value & financing
  "estimatedValue",
  "budget",
  "currency",
  "funding",
  "fundingAgency",
  // guarantees
  "bidBond",
  "bidBondAmount",
  "bidBondCurrency",
  "initialGuarantee",
  "performanceBond",
  "guarantee",
  // submission
  "submissionMethod",
  "submissionAddress",
  "submissionDeadline",
  "openingAt",
  "openingAddress",
  // site & pre-bid
  "siteVisitRequired",
  "siteVisitAt",
  "siteVisitAddress",
  "preBidConference",
  "preBidDeadline",
  "preBidAddress",
  // eligibility
  "eligibility",
  // location & project
  "location",
  "city",
  "region",
  "projectName",
  "projectId",
  "programme",
];

export function constructionDefaults() {
  return Object.fromEntries(CONSTRUCTION_FIELDS.map((field) => [field, null]));
}

/** Layer nullable construction fields onto a tender, filling what we can read. */
export function applyConstruction(tender, text = "", extras = {}) {
  const body = String(
    text || `${tender.title || ""} ${tender.description || ""} ${tender.summary || ""}`
  );
  const pick = (re) => {
    const match = body.match(re);
    return match ? match[1].replace(/\s+/g, " ").trim() : null;
  };

  const merged = { ...constructionDefaults(), ...tender, ...extras };

  if (tender.detail && typeof tender.detail === "object") {
    merged.contractDuration ??= tender.detail.contractDuration ?? null;
    merged.guarantee ??= tender.detail.guarantee ?? null;
    merged.submissionMethod ??= tender.detail.submissionMethod ?? null;
    merged.initialGuarantee ??= tender.detail.initialGuarantee ?? null;
    merged.bidBond ??= tender.detail.initialGuarantee ?? null;
  }

  merged.scope ??= tender.description || null;
  merged.procurementMethod ??= tender.tenderType || null;
  merged.location ??= [tender.city, tender.region, tender.country].filter(Boolean).join(", ") || null;
  merged.projectName ??= tender.project?.name || null;
  merged.projectId ??= tender.project?.id || null;
  merged.estimatedValue ??= tender.budget ?? null;
  merged.budget ??= tender.budget ?? null;
  merged.currency ??= tender.currency ?? null;
  merged.fundingAgency ??= tender.client || null;

  // best-effort reads from the notice text
  merged.contractDuration ??= pick(/(?:contract duration|contract period|duration of contract|مدة العقد|durée du contrat)\s*[:\-]?\s*([^\n,;.]{2,80})/i);
  merged.submissionMethod ??= pick(/(?:submission method|method of submission|mode of submission|طريقة تقديم العروض|Modalités de réponse)\s*[:\-]?\s*([^\n.;]{2,120})/i);
  merged.submissionAddress ??= pick(/(?:submission address|address of submission|adresse de dépôt des offres|عنوان التقديم|Adresse de dépôt)\s*[:\-]?\s*([^\n.;]{2,200})/i);
  merged.openingAddress ??= pick(/(?:opening address|lieu d'ouverture des plis|مكان فتح العروض|opening location)\s*[:\-]?\s*([^\n.;]{2,200})/i);
  merged.bidBond ??= pick(/(?:tender bond|bid bond|tender security|الضمان الابتدائي|caution provisoire|Tender Bond)\s*[:\-]?\s*([^\n,;.]{1,80})/i);
  merged.performanceBond ??= pick(/(?:performance bond|performance guarantee|الضمان النهائي)\s*[:\-]?\s*([^\n,;.]{1,80})/i);
  merged.guarantee ??= pick(/(?:guarantee|الضمان)\s*[:\-]?\s*([^\n,;.]{1,80})/i);
  merged.eligibility ??= pick(/(?:eligibility|qualification|مؤهل|الأهلية|Qualifications)\s*[:\-]?\s*([^\n.;]{2,200})/i);
  merged.lot ??= pick(/(?:lot|tranche|قسم)\s*[:\-]?\s*([^\n,;.]{1,60})/i);
  merged.contractType ??= pick(/(?:contract type|نوع العقد|type of contract|Type d'annonce)\s*[:\-]?\s*([^\n,;.]{2,80})/i);

  return merged;
}
