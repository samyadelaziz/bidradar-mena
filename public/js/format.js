/* Shared formatting and small rendering helpers. */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function icon(name, cls = "icon") {
  return `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

/** Only allow http(s) links through to href attributes. */
export function safeUrl(value) {
  const url = String(value || "").trim();
  return /^https?:\/\//i.test(url) ? url : "";
}

export function fmtDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function fmtShortDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function fmtDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${fmtDate(iso)} · ${hh}:${mm}`;
}

export function relTime(iso) {
  if (!iso) return "never";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "never";
  const diff = Date.now() - then;
  if (diff < 45_000) return "just now";
  const mins = Math.round(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return fmtDate(iso);
}

export function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString("en-US") : "0";
}

export function money(amount, currency = "") {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return "";
  const formatted = n >= 1000
    ? n.toLocaleString("en-US", { maximumFractionDigits: 0 })
    : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `${formatted}${currency ? ` ${currency}` : ""}`;
}

export function fitClass(score) {
  if (score >= 75) return "super";
  if (score >= 60) return "good";
  if (score >= 45) return "mid";
  return "low";
}

export function fitLabel(score) {
  if (score >= 75) return "Strong fit";
  if (score >= 60) return "Good fit";
  if (score >= 45) return "Possible fit";
  return "Low fit";
}

const RING_C = 2 * Math.PI * 19;

export function fitRing(score = 0, extraClass = "") {
  const s = Math.max(0, Math.min(100, Number(score) || 0));
  const offset = RING_C * (1 - s / 100);
  return `
    <div class="fit-ring ${fitClass(s)} ${extraClass}" title="Consulting-engineering fit: ${s}/100">
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle class="ring-bg" cx="22" cy="22" r="19"/>
        <circle class="ring-val" cx="22" cy="22" r="19"
          stroke-dasharray="${RING_C.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/>
      </svg>
      <b>${s}</b>
    </div>`;
}

export function deadlineLabel(daysLeft) {
  if (daysLeft === null || daysLeft === undefined) return "Rolling";
  if (daysLeft < 0) return "Closed";
  if (daysLeft === 0) return "Closes today";
  if (daysLeft === 1) return "1 day left";
  return `${daysLeft} days left`;
}

export function deadlineClass(daysLeft) {
  if (daysLeft === null || daysLeft === undefined) return "";
  if (daysLeft < 0) return "closed";
  if (daysLeft <= 7) return "urgent";
  if (daysLeft <= 14) return "soon";
  return "";
}

export function shortCountry(code) {
  const map = {
    SA: "KSA", AE: "UAE", QA: "QAT", KW: "KWT", OM: "OMN", BH: "BHR",
    JO: "JOR", LB: "LBN", IQ: "IRQ", SY: "SYR", PS: "PSE", YE: "YEM",
    EG: "EGY", LY: "LBY", TN: "TUN", DZ: "DZA", MA: "MAR", DJ: "DJI", SD: "SDN",
  };
  return map[String(code || "").toUpperCase()] || String(code || "—").slice(0, 3).toUpperCase();
}

export function truncate(text, max = 200) {
  const value = String(text || "").trim();
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1).trimEnd()}…`;
}

export function debounce(fn, wait = 180) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function downloadFile(filename, content, type = "text/csv;charset=utf-8") {
  const blob = new Blob(["\uFEFF", content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
