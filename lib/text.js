/**
 * Text helpers shared by the providers and the classifier.
 * Everything here is dependency-free so the app runs on a clean Node 20 install.
 */

const NAMED = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  ndash: "–",
  mdash: "—",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  deg: "°",
};

function codePoint(value) {
  try {
    if (value === 0 || value > 0x10ffff) return " ";
    return String.fromCodePoint(value);
  } catch {
    return " ";
  }
}

export function decodeEntities(input = "") {
  return String(input)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => codePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => codePoint(Number(dec)))
    .replace(/&([a-zA-Z]+);/g, (match, name) => {
      const key = name.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED, key) ? NAMED[key] : match;
    });
}

/** Convert an HTML fragment into readable plain text. */
export function stripHtml(html = "") {
  const withoutBlocks = String(html)
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|td|th)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(withoutBlocks)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t\u200e\u200f]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function cleanText(value = "") {
  return decodeEntities(String(value))
    .replace(/\u00a0/g, " ")
    .replace(/[\u200b-\u200f\u202a-\u202e]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normalise Arabic + Latin text for matching. Arabic diacritics, tatweel and
 * the common alef/ya/ta-marbuta variants are folded so keywords match reliably.
 */
export function normalize(value = "") {
  return String(value)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064b-\u0652\u0670\u0640]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[’'`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasLatin(value) {
  return /[a-z]/i.test(value);
}

export function hasArabic(value) {
  return /[\u0600-\u06ff]/.test(value);
}

export function detectLanguage(value) {
  const text = String(value || "");
  const arabic = (text.match(/[\u0600-\u06ff]/g) || []).length;
  const latin = (text.match(/[a-z]/gi) || []).length;
  if (arabic > latin) return "ar";
  if (latin > 0) return "en";
  return "other";
}

// Arabic attaches conjunctions and prepositions to words ("والاستشارات",
// "بالمياه"). Strip the common prefixes so a token can still match a keyword.
const AR_PREFIXES = ["وال", "بال", "كال", "فال", "لل", "ال", "و", "ف", "ب", "ك", "ل"];

function stripArabicPrefix(token) {
  for (const prefix of AR_PREFIXES) {
    if (token.length >= prefix.length + 3 && token.startsWith(prefix)) {
      return token.slice(prefix.length);
    }
  }
  return token;
}

/**
 * Word-aware matching for Arabic and Latin text. Arabic is matched per token
 * (with common prefixes removed) so "السبرانية" no longer matches "سبر" and
 * "تخطيط القلب" no longer matches "تخطيط". Multi-word keywords stay substring
 * matches because the phrases are specific enough.
 */
export function containsAny(normalizedText, normalizedWords) {
  if (!normalizedText) return false;
  const tokens = normalizedText.split(" ").filter(Boolean);
  const exact = new Set(tokens);
  const stripped = new Set(tokens.map(stripArabicPrefix));

  for (const raw of normalizedWords) {
    const word = String(raw || "").trim();
    if (!word) continue;
    if (word.includes(" ")) {
      if (normalizedText.includes(word)) return true;
      continue;
    }
    if (/^[a-z0-9]+$/.test(word)) {
      if (exact.has(word)) return true;
    } else if (exact.has(word) || stripped.has(word)) {
      return true;
    }
  }
  return false;
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function truncate(value, max = 6000) {
  const text = String(value || "").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** Parse ISO, "30-Nov-2026", "20-Dec-26", "17/12/2026" into an ISO string. */
export function parseDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const text = String(value).trim();
  if (!text || text.startsWith("0001-01-01")) return null;

  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const d = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const named = text.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{2,4})$/);
  if (named) {
    const day = Number(named[1]);
    const month = MONTHS[named[2].slice(0, 4).toLowerCase()] || MONTHS[named[2].slice(0, 3).toLowerCase()];
    let year = Number(named[3]);
    if (year < 100) year += 2000;
    if (month) {
      const d = new Date(Date.UTC(year, month - 1, day));
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
  }

  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slash) {
    const d = new Date(Date.UTC(Number(slash[3]), Number(slash[2]) - 1, Number(slash[1])));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function daysBetween(fromIso, toIso = new Date().toISOString()) {
  if (!fromIso) return null;
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.ceil((from - to) / 86_400_000);
}

export function addDays(date, days) {
  return new Date(date.getTime() + days * 86_400_000);
}

/* ---------------- Contact + budget extraction ---------------- */

export function extractEmail(text = "") {
  const match = String(text).match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/);
  return match ? match[0].replace(/[.,;:]+$/, "") : "";
}

export function extractPhone(text = "") {
  const cleaned = String(text);
  const match = cleaned.match(/(?:\+\d{1,3}[\s.-]?)?\(?\d{1,4}\)?[\s.-]?\d{2,4}[\s.-]?\d{2,4}[\s.-]?\d{0,4}/);
  if (!match) return "";
  let phone = match[0].replace(/\s+/g, " ").trim();
  // Reject dates / times and very short digit runs.
  if (/^\d{1,4}[/\-.]\d{1,2}[/\-.]\d{2,4}/.test(phone)) return "";
  if (/^\d{1,2}:\d{2}/.test(phone)) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return "";
  return phone;
}

const CONTACT_LABELS =
  "Contact Administratif|Contact Person|Contact Name|Contact|Contacto|الاسم|المسؤول|جهة الاتصال|الاتصال|اسم المسؤول|Surname|Nom";

/** Pull a contact {name,email,phone} from free text. Returns null if none. */
export function extractContact(text = "", organization = "") {
  const body = String(text);
  const email = extractEmail(body);
  const phone = extractPhone(body);
  let name = "";
  const labelRe = new RegExp(`(?:${CONTACT_LABELS})\\s*[:\\-]\\s*([^\\n,;@]{2,80})`, "i");
  const nameMatch = body.match(labelRe);
  if (nameMatch) {
    name = nameMatch[1].replace(email, "").replace(phone, "").replace(/\s+/g, " ").trim();
  }
  if (!email && !phone && !name) return null;
  return {
    name: cleanText(name),
    title: "",
    organization: cleanText(organization),
    email: cleanText(email),
    phone: cleanText(phone),
    address: "",
    country: "",
  };
}

const CURRENCIES =
  "SAR|QAR|MAD|EGP|USD|EUR|GBP|AED|KWD|OMR|BHD|JOD|LBP|TND|DZD|LYD|SDG|NGN|KES|TZS|UGX|ETB|ZAR|GHS|XOF|XAF|MRU|MUR|SCR|RWF|BIF|MWK|ZMW|BWP|NAD|AOA|MZN|SZL|LSL|KMF|DJF|SOS|SRD|TTD|JPY|CNY|TRY";

/** Best-effort estimated-value extraction. Returns {value,currency} or null. */
export function extractBudget(text = "", defaultCurrency = "") {
  const body = String(text);
  const label =
    "estimated value|estimated budget|estimated cost|project value|contract value|tender value|budget|estimated amount|قيمة المناقصة|القيمة التقديرية|الميزانية|التكلفة التقديرية|قيمة المشروع|ميزانية|Estimation|Estimation TTC";
  const re = new RegExp(`(?:${label})\\s*(?:\\*\\s*)?[:\\-]?\\s*(?:\\()?(?:en )?(?:Dhs TTC|MAD|${CURRENCIES})?(?:\\s*[\\)])?\\s*([\\d][\\d\\s.,]*(?:\\d))`, "i");
  const match = body.match(re);
  if (!match || !match[1]) return null;
  let raw = match[1].replace(/\s/g, "");
  // Normalise 1.234.567,89 / 1,234,567.89 styles.
  if (/\.\d{3}/.test(raw) && /,\d{1,2}$/.test(raw)) raw = raw.replace(/\./g, "").replace(",", ".");
  else if (/,\d{3}/.test(raw) && /\.\d{1,2}$/.test(raw)) raw = raw.replace(/,/g, "");
  else if (/,\d{3}/.test(raw) && !/\.\d/.test(raw)) raw = raw.replace(/,/g, "");
  else raw = raw.replace(/,(?=\d{1,2}$)/, ".");
  raw = raw.replace(/,(?!\d)/g, "");
  const value = Number(raw.replace(/[^\d.]/g, ""));
  if (!Number.isFinite(value) || value <= 0) return null;
  const currencyMatch = body.slice(Math.max(0, match.index - 30), match.index + match[0].length + 30).match(new RegExp(`\\b(${CURRENCIES}|MAD|Dhs|ريال|ر.س|درهم|دينار)\\b`, "i"));
  const currency = (currencyMatch?.[1] || defaultCurrency || "").toUpperCase().replace("DHS", "MAD");
  return { value, currency };
}

