import fs from "node:fs/promises";
import path from "node:path";
import { DB_FILE, DATA_DIR, config } from "./config.js";
import { daysBetween } from "./text.js";
import { fitLabel, categoryColor } from "./classify.js";

const EMPTY = () => ({
  version: 1,
  updatedAt: null,
  tenders: [],
  projects: [],
  pipeline: [],
  meta: {
    lastSync: null,
    lastAttempt: null,
    syncing: false,
    progress: null,
    sources: {},
    notes: [],
  },
});

export const PIPELINE_STATUSES = ["watching", "preparing", "submitted", "won", "lost"];

let cache = null;
let writeQueue = Promise.resolve();

export async function loadDB() {
  if (cache) return cache;
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(DB_FILE, "utf8");
    const parsed = JSON.parse(raw);
    cache = {
      ...EMPTY(),
      ...parsed,
      meta: { ...EMPTY().meta, ...(parsed.meta || {}) },
      tenders: Array.isArray(parsed.tenders) ? parsed.tenders : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      pipeline: Array.isArray(parsed.pipeline) ? parsed.pipeline : [],
    };
  } catch {
    cache = EMPTY();
  }

  // A fresh process cannot have a sync in flight. Clear state left by a crash
  // so the scheduler and the UI do not wait forever.
  cache.meta.syncing = false;
  cache.meta.progress = null;
  for (const source of Object.values(cache.meta.sources || {})) {
    if (source && source.status === "syncing") source.status = "idle";
  }
  return cache;
}

export function getDB() {
  if (!cache) throw new Error("Database not loaded");
  return cache;
}

export function persist() {
  const db = getDB();
  db.updatedAt = new Date().toISOString();
  const payload = JSON.stringify(db);
  writeQueue = writeQueue.then(async () => {
    const tmp = `${DB_FILE}.tmp`;
    await fs.writeFile(tmp, payload, "utf8");
    await fs.rename(tmp, DB_FILE);
  }).catch((error) => {
    console.error("[store] write failed:", error.message);
  });
  return writeQueue;
}

/** Merge freshly fetched tenders without losing enriched details or first-seen dates. */
export function mergeTenders(incoming) {
  const db = getDB();
  const map = new Map(db.tenders.map((t) => [t.id, t]));
  let added = 0;

  for (const fresh of incoming) {
    const old = map.get(fresh.id);
    if (!old) {
      map.set(fresh.id, fresh);
      added += 1;
      continue;
    }
    const keepEnriched =
      Boolean(old.detailAt) &&
      (!fresh.detailAt || new Date(old.detailAt) >= new Date(fresh.detailAt));
    const merged = {
      ...old,
      ...fresh,
      firstSeenAt: old.firstSeenAt || fresh.firstSeenAt,
      lastSeenAt: fresh.lastSeenAt || new Date().toISOString(),
      // Listing refreshes often have no description; never wipe enriched content.
      description: fresh.description || old.description || "",
      summary: fresh.summary || old.summary || "",
      detail: fresh.detail || old.detail || null,
      detailAt: fresh.detailAt || old.detailAt || null,
      contact: fresh.contact || old.contact || null,
      region: fresh.region || old.region || null,
      city: fresh.city || old.city || null,
      budget: fresh.budget ?? old.budget ?? null,
      // A fresh listing row is scored from the title alone. When the stored
      // record already has a detail-page classification, that richer score wins.
      ...(keepEnriched
        ? {
            relevance: old.relevance,
            category: old.category,
            sector: old.sector,
            fitReasons: old.fitReasons,
            tags: old.tags,
            engineering: old.engineering,
            deadline: old.deadline || fresh.deadline,
            publishedAt: old.publishedAt || fresh.publishedAt,
            openingAt: old.openingAt || fresh.openingAt,
            fees: old.fees ?? fresh.fees,
            currency: old.currency || fresh.currency,
            budget: old.budget ?? fresh.budget,
            client: old.client || fresh.client,
            tenderType: old.tenderType || fresh.tenderType,
            contact: old.contact || fresh.contact,
            documents: old.documents || fresh.documents,
          }
        : {}),
    };
    map.set(fresh.id, merged);
  }

  db.tenders = [...map.values()];
  return { added, total: db.tenders.length };
}

/** Drop stale tenders while keeping the database small. */
export function pruneTenders({ keepDays = 45 } = {}) {
  const db = getDB();
  const now = Date.now();
  const cutoff = now - keepDays * 86_400_000;

  db.tenders = db.tenders.filter((tender) => {
    const deadline = tender.deadline ? new Date(tender.deadline).getTime() : null;
    const seen = tender.lastSeenAt ? new Date(tender.lastSeenAt).getTime() : 0;
    if (deadline && deadline < cutoff) return false;
    if (!deadline && seen < cutoff) return false;
    return true;
  });

  // Guard against runaway databases if a provider returns a huge list.
  if (db.tenders.length > 8000) {
    db.tenders.sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0));
    db.tenders = db.tenders.slice(0, 8000);
  }
}

/** Replace the stored project pipeline (only replaced on a successful fetch). */
export function setProjects(projects) {
  const db = getDB();
  db.projects = Array.isArray(projects) ? projects : [];
  return db.projects.length;
}

export function getProjects() {
  return getDB().projects || [];
}

export function computeProjectStats(projects = []) {
  const byCountry = new Map();
  const bySector = new Map();
  const byRegion = new Map();
  let funding = 0;
  let withBudget = 0;
  let newest = null;

  for (const project of projects) {
    byCountry.set(project.country, (byCountry.get(project.country) || 0) + 1);
    bySector.set(project.sector || "General", (bySector.get(project.sector || "General") || 0) + 1);
    byRegion.set(project.region, (byRegion.get(project.region) || 0) + 1);
    const amount = Number(project.budget) || 0;
    if (amount > 0) {
      funding += amount;
      withBudget += 1;
    }
    if (project.approvedAt && (!newest || new Date(project.approvedAt) > new Date(newest))) {
      newest = project.approvedAt;
    }
  }

  return {
    total: projects.length,
    countries: byCountry.size,
    funding,
    withBudget,
    newest,
    regions: [...byRegion.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    sectors: [...bySector.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
  };
}

const NEW_WINDOW_MS = 7 * 86_400_000;

/** Prefer the publication date so "new" means newly published, not newly cached. */
export function isNewTender(tender) {
  const published = tender.publishedAt ? new Date(tender.publishedAt).getTime() : null;
  if (Number.isFinite(published)) return Date.now() - published < NEW_WINDOW_MS;
  const seen = tender.firstSeenAt ? new Date(tender.firstSeenAt).getTime() : null;
  return Number.isFinite(seen) ? Date.now() - seen < NEW_WINDOW_MS : false;
}

export function decorateTender(tender) {
  const daysLeft = tender.deadline ? daysBetween(tender.deadline) : null;
  const deadlineState =
    daysLeft === null ? "open" : daysLeft < 0 ? "closed" : daysLeft <= 7 ? "soon" : "open";
  const isNew = isNewTender(tender);

  return {
    ...tender,
    daysLeft,
    deadlineState,
    isNew,
    fitLabel: fitLabel(tender.relevance || 0),
    categoryColor: categoryColor(tender.category),
  };
}

export function toListItem(tender) {
  const decorated = decorateTender(tender);
  const {
    description,
    raw,
    detail,
    ...rest
  } = decorated;
  return {
    ...rest,
    summary: tender.summary || (description ? description.slice(0, 240) : ""),
  };
}

export function toDetail(tender) {
  return decorateTender(tender);
}

export function findTender(id) {
  return getDB().tenders.find((t) => t.id === id) || null;
}

export function pipelineEntry(tenderId) {
  return getDB().pipeline.find((p) => p.tenderId === tenderId) || null;
}

export function setPipeline(tenderId, { status, notes = "", owner = "" }) {
  const db = getDB();
  const existing = db.pipeline.find((p) => p.tenderId === tenderId);
  const now = new Date().toISOString();
  if (existing) {
    existing.status = status;
    existing.notes = String(notes || "").slice(0, 4000);
    existing.owner = String(owner || "").slice(0, 120);
    existing.updatedAt = now;
    return existing;
  }
  const entry = {
    tenderId,
    status,
    notes: String(notes || "").slice(0, 4000),
    owner: String(owner || "").slice(0, 120),
    createdAt: now,
    updatedAt: now,
  };
  db.pipeline.push(entry);
  return entry;
}

export function removePipeline(tenderId) {
  const db = getDB();
  const before = db.pipeline.length;
  db.pipeline = db.pipeline.filter((p) => p.tenderId !== tenderId);
  return db.pipeline.length !== before;
}

export function computeStats(tenders, pipeline = []) {
  const engineering = tenders.filter((t) => (t.relevance || 0) >= config.minFit);
  const now = Date.now();

  const byCountry = new Map();
  const byCategory = new Map();
  const bySource = new Map();
  let closing7 = 0;
  let new7 = 0;
  let highFit = 0;
  let closed = 0;

  for (const tender of engineering) {
    byCountry.set(tender.country, (byCountry.get(tender.country) || 0) + 1);
    byCategory.set(tender.category, (byCategory.get(tender.category) || 0) + 1);
    bySource.set(tender.source, (bySource.get(tender.source) || 0) + 1);

    const deadline = tender.deadline ? new Date(tender.deadline).getTime() : null;
    if (deadline && deadline < now) closed += 1;
    else if (deadline && deadline - now <= 7 * 86_400_000) closing7 += 1;

    if (isNewTender(tender)) new7 += 1;
    if ((tender.relevance || 0) >= 70) highFit += 1;
  }

  const pipelineCounts = Object.fromEntries(PIPELINE_STATUSES.map((s) => [s, 0]));
  for (const entry of pipeline) {
    if (pipelineCounts[entry.status] !== undefined) pipelineCounts[entry.status] += 1;
  }

  return {
    total: tenders.length,
    engineering: engineering.length,
    highFit,
    closing7,
    new7,
    closed,
    countries: byCountry.size,
    countriesBreakdown: [...byCountry.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    categories: [...byCategory.entries()]
      .map(([name, count]) => ({ name, count, color: categoryColor(name) }))
      .sort((a, b) => b.count - a.count),
    sources: [...bySource.entries()].map(([id, count]) => ({ id, count })),
    pipeline: pipelineCounts,
  };
}

export function sourceState() {
  const db = getDB();
  return db.meta.sources || {};
}

export { DB_FILE, DATA_DIR, path };
