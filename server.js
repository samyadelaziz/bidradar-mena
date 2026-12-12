import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { exec } from "node:child_process";
import { config, PUBLIC_DIR } from "./lib/config.js";
import {
  loadDB,
  getDB,
  persist,
  toListItem,
  toDetail,
  findTender,
  computeStats,
  computeProjectStats,
  setPipeline,
  removePipeline,
  PIPELINE_STATUSES,
} from "./lib/store.js";
import { runSync, isSyncing, syncStatus } from "./lib/sync.js";
import { liveSources, officialPortals } from "./lib/sources.js";
import { projectsSource } from "./lib/providers/projects.js";
import { enrichEtimad } from "./lib/providers/etimad.js";
import { enrichUndp } from "./lib/providers/undp.js";
import { enrichUngm } from "./lib/providers/ungm.js";
import { enrichQatar } from "./lib/providers/qatar.js";
import { enrichMorocco } from "./lib/providers/morocco.js";
import { enrichEbrd } from "./lib/providers/ebrd.js";
import { COUNTRIES, CATEGORIES } from "./lib/classify.js";

const DETAIL_ENRICHERS = {
  etimad: enrichEtimad,
  undp: enrichUndp,
  ungm: enrichUngm,
  qatar: enrichQatar,
  morocco: enrichMorocco,
  ebrd: enrichEbrd,
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(res, status, text, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(text);
}

async function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function bootstrapPayload() {
  const db = getDB();
  const stats = computeStats(db.tenders, db.pipeline);
  const tenders = [...db.tenders]
    .sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0))
    .slice(0, 6000)
    .map(toListItem);

  const projects = (db.projects || []).slice(0, 1500);

  return {
    generatedAt: new Date().toISOString(),
    tenders,
    projects,
    projectStats: computeProjectStats(projects),
    stats,
    pipeline: db.pipeline,
    sync: syncStatus(),
    config: {
      minFit: config.minFit,
      intervalMinutes: config.syncIntervalMin,
      autoSync: config.autoSync,
      detailBudget: config.detailBudget,
    },
    liveSources,
    projectSource: projectsSource,
    officialPortals,
    countries: COUNTRIES.map(({ code, name, region }) => ({ code, name, region })),
    categories: CATEGORIES,
  };
}

async function ensureDetail(tender, { force = false } = {}) {
  if (!tender) return tender;
  const enricher = DETAIL_ENRICHERS[tender.source];
  if (!enricher) return tender;
  if (tender.detailAt && !force) return tender;

  const lastAttempt = tender.detailAttemptAt ? new Date(tender.detailAttemptAt).getTime() : 0;
  if (!force && lastAttempt && Date.now() - lastAttempt < 3_600_000) return tender;

  tender.detailAttemptAt = new Date().toISOString();
  try {
    const enriched = await enricher(tender);
    Object.assign(tender, enriched);
    tender.lastSeenAt = tender.lastSeenAt || new Date().toISOString();
    await persist();
  } catch (error) {
    console.warn(`[detail] ${tender.id}: ${error.message}`);
  }
  return tender;
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, {
      ok: true,
      uptime: Math.round(process.uptime()),
      tenders: getDB().tenders.length,
      syncing: isSyncing(),
    });
  }

  if (req.method === "GET" && pathname === "/api/bootstrap") {
    return sendJson(res, 200, bootstrapPayload());
  }

  if (req.method === "GET" && pathname === "/api/status") {
    return sendJson(res, 200, {
      ...syncStatus(),
      stats: computeStats(getDB().tenders, getDB().pipeline),
    });
  }

  if (req.method === "GET" && pathname === "/api/tenders") {
    const db = getDB();
    const q = (url.searchParams.get("q") || "").toLowerCase().trim();
    const country = url.searchParams.get("country");
    const region = url.searchParams.get("region");
    const source = url.searchParams.get("source");
    const fit = Number(url.searchParams.get("fit") || 0);
    const tenderType = url.searchParams.get("tenderType");
    const currency = url.searchParams.get("currency");
    const sector = url.searchParams.get("sector");
    const hasBudget = url.searchParams.get("hasBudget");
    const publishedWithin = url.searchParams.get("publishedWithin");
    const sort = url.searchParams.get("sort") || "fit";
    const order = url.searchParams.get("order") || "desc";

    let items = db.tenders;
    if (country) items = items.filter((t) => t.countryCode === country);
    if (region) items = items.filter((t) => t.region === region);
    if (source) items = items.filter((t) => t.source === source);
    if (tenderType) items = items.filter((t) => t.tenderType === tenderType);
    if (currency) items = items.filter((t) => t.currency === currency);
    if (sector) items = items.filter((t) => t.sector === sector);
    if (fit) items = items.filter((t) => (t.relevance || 0) >= fit);
    if (hasBudget === "1") items = items.filter((t) => Number(t.budget || 0) > 0);
    if (hasBudget === "0") items = items.filter((t) => !t.budget || Number(t.budget) <= 0);
    if (publishedWithin) {
      const cutoff = Date.now() - Number(publishedWithin) * 86_400_000;
      items = items.filter((t) => {
        const p = t.publishedAt ? new Date(t.publishedAt).getTime() : 0;
        return p >= cutoff;
      });
    }
    if (q) {
      items = items.filter((t) =>
        `${t.title} ${t.client} ${t.ref} ${t.country} ${t.sector} ${t.summary || ""}`.toLowerCase().includes(q)
      );
    }

    const desc = order === "desc";
    const mult = desc ? -1 : 1;
    items = [...items].sort((a, b) => {
      let cmp = 0;
      if (sort === "fit") cmp = (b.relevance || 0) - (a.relevance || 0);
      else if (sort === "deadline") {
        const ad = a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY;
        const bd = b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY;
        cmp = ad - bd;
      } else if (sort === "newest") {
        cmp = new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0);
      } else if (sort === "value") {
        cmp = (Number(b.budget) || 0) - (Number(a.budget) || 0);
      } else if (sort === "title") {
        cmp = String(a.title || "").localeCompare(String(b.title || ""), "en");
      } else if (sort === "country") {
        cmp = String(a.country || "").localeCompare(String(b.country || ""), "en");
      } else if (sort === "client") {
        cmp = String(a.client || "").localeCompare(String(b.client || ""), "en");
      } else if (sort === "daysLeft") {
        const ad = a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY;
        const bd = b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY;
        cmp = ad - bd;
      }
      return cmp * mult;
    });

    return sendJson(res, 200, { total: items.length, tenders: items.map(toListItem) });
  }

  if (req.method === "GET" && pathname === "/api/projects") {
    const db = getDB();
    const q = (url.searchParams.get("q") || "").toLowerCase().trim();
    const country = url.searchParams.get("country");
    const region = url.searchParams.get("region");
    const sector = url.searchParams.get("sector");
    const fit = Number(url.searchParams.get("fit") || 0);
    const sort = url.searchParams.get("sort") || "newest";
    const order = url.searchParams.get("order") || "desc";

    let items = [...(db.projects || [])];
    if (country) items = items.filter((p) => p.countryCode === country);
    if (region) items = items.filter((p) => p.region === region);
    if (sector) items = items.filter((p) => p.sector === sector);
    if (fit) items = items.filter((p) => (p.relevance || 0) >= fit);
    if (q) {
      items = items.filter((p) =>
        `${p.title} ${p.country} ${p.sector} ${p.borrower} ${p.implementingAgency} ${p.summary || ""} ${p.description || ""}`
          .toLowerCase()
          .includes(q)
      );
    }

    const mult = order === "asc" ? 1 : -1;
    items.sort((a, b) => {
      let cmp = 0;
      if (sort === "newest") cmp = new Date(a.approvedAt || 0) - new Date(b.approvedAt || 0);
      else if (sort === "value") cmp = (Number(a.budget) || 0) - (Number(b.budget) || 0);
      else if (sort === "country") cmp = String(a.country || "").localeCompare(String(b.country || ""), "en");
      else if (sort === "title") cmp = String(a.title || "").localeCompare(String(b.title || ""), "en");
      else if (sort === "fit") cmp = (a.relevance || 0) - (b.relevance || 0);
      else if (sort === "closing") {
        const ad = a.closingAt ? new Date(a.closingAt).getTime() : Number.POSITIVE_INFINITY;
        const bd = b.closingAt ? new Date(b.closingAt).getTime() : Number.POSITIVE_INFINITY;
        cmp = ad - bd;
      }
      return cmp * mult;
    });

    return sendJson(res, 200, {
      total: items.length,
      projects: items.slice(0, 1500),
      stats: computeProjectStats(db.projects || []),
    });
  }

  const detailMatch = pathname.match(/^\/api\/tenders\/([^/]+)$/);
  if (req.method === "GET" && detailMatch) {
    const id = decodeURIComponent(detailMatch[1]);
    const tender = findTender(id);
    if (!tender) return sendJson(res, 404, { error: "Tender not found" });
    if (url.searchParams.get("full") === "1") await ensureDetail(tender);
    return sendJson(res, 200, { tender: toDetail(tender) });
  }

  const refreshMatch = pathname.match(/^\/api\/tenders\/([^/]+)\/refresh$/);
  if (req.method === "POST" && refreshMatch) {
    const id = decodeURIComponent(refreshMatch[1]);
    const tender = findTender(id);
    if (!tender) return sendJson(res, 404, { error: "Tender not found" });
    await ensureDetail(tender, { force: true });
    return sendJson(res, 200, { tender: toDetail(tender) });
  }

  if (req.method === "POST" && pathname === "/api/refresh") {
    if (isSyncing()) return sendJson(res, 200, { started: false, syncing: true });
    runSync("manual");
    return sendJson(res, 202, { started: true, syncing: true });
  }

  if (req.method === "GET" && pathname === "/api/pipeline") {
    return sendJson(res, 200, { entries: getDB().pipeline });
  }

  const pipelineMatch = pathname.match(/^\/api\/pipeline\/([^/]+)$/);
  if (pipelineMatch && (req.method === "PUT" || req.method === "PATCH")) {
    const tenderId = decodeURIComponent(pipelineMatch[1]);
    if (!findTender(tenderId)) return sendJson(res, 404, { error: "Tender not found" });
    const body = await readBody(req);
    const status = String(body.status || "watching");
    if (!PIPELINE_STATUSES.includes(status)) {
      return sendJson(res, 400, { error: `status must be one of ${PIPELINE_STATUSES.join(", ")}` });
    }
    const entry = setPipeline(tenderId, { status, notes: body.notes, owner: body.owner });
    await persist();
    return sendJson(res, 200, { entry });
  }

  if (pipelineMatch && req.method === "DELETE") {
    const tenderId = decodeURIComponent(pipelineMatch[1]);
    const removed = removePipeline(tenderId);
    await persist();
    return sendJson(res, 200, { removed });
  }

  return sendJson(res, 404, { error: "Unknown API route" });
}

async function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";

  const publicRoot = path.resolve(PUBLIC_DIR);
  const target = path.resolve(publicRoot, `.${pathname}`);
  if (!target.startsWith(`${publicRoot}${path.sep}`)) {
    return sendText(res, 403, "Forbidden");
  }

  try {
    const stat = await fs.stat(target);
    if (stat.isDirectory()) throw new Error("directory");
    const ext = path.extname(target).toLowerCase();
    const data = await fs.readFile(target);
    const revalidate = [".html", ".js", ".mjs", ".css"].includes(ext);
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": revalidate ? "no-cache" : "public, max-age=86400",
      "Content-Length": data.length,
    });
    res.end(data);
  } catch {
    // Single-page app fallback.
    try {
      const data = await fs.readFile(path.join(PUBLIC_DIR, "index.html"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
      res.end(data);
    } catch {
      sendText(res, 404, "Not found");
    }
  }
}

const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");

  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendText(res, 405, "Method not allowed");
      return;
    }
    await serveStatic(req, res, url);
  } catch (error) {
    console.error("[server]", error);
    if (!res.headersSent) sendJson(res, 500, { error: "Internal server error" });
    else res.end();
  }
});

function openBrowser(url) {
  const command =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(command, () => {
    /* the browser is a convenience; never fail the server over it */
  });
}

async function start() {
  await loadDB();
  const db = getDB();
  db.meta.sources = db.meta.sources || {};

  const intervalMs = config.syncIntervalMin * 60_000;
  const lastSync = db.meta.lastSync ? new Date(db.meta.lastSync).getTime() : 0;
  const lastAttempt = db.meta.lastAttempt ? new Date(db.meta.lastAttempt).getTime() : 0;
  const dueAt = lastSync + intervalMs;
  const attemptCoolDown = lastAttempt + 10 * 60_000;

  if (config.autoSync && (!lastSync || Date.now() > dueAt) && Date.now() > attemptCoolDown) {
    setTimeout(() => {
      if (!isSyncing()) runSync(db.tenders.length ? "scheduled" : "startup");
    }, 1500);
  }

  if (config.autoSync) {
    const timer = setInterval(() => {
      const current = getDB();
      const last = current.meta.lastSync ? new Date(current.meta.lastSync).getTime() : 0;
      const attempt = current.meta.lastAttempt ? new Date(current.meta.lastAttempt).getTime() : 0;
      if (!isSyncing() && Date.now() > last + intervalMs && Date.now() > attempt + 10 * 60_000) {
        runSync("scheduled");
      }
    }, 5 * 60_000);
    timer.unref();
  }

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      const url = `http://localhost:${config.port}`;
      console.log("");
      console.log(`  Port ${config.port} is already in use.`);
      console.log(`  If BidRadar MENA is already running, open ${url}`);
      console.log("");
      if (process.argv.includes("--open")) openBrowser(url);
      setTimeout(() => process.exit(process.argv.includes("--open") ? 0 : 1), 800);
      return;
    }
    console.error(error);
    process.exit(1);
  });

  server.listen(config.port, () => {
    console.log("");
    console.log("  BidRadar MENA");
    console.log(`  Middle East tender intelligence for consulting engineering`);
    console.log(`  → http://localhost:${config.port}`);
    console.log(`  ${db.tenders.length} tenders in the local cache`);
    console.log("");
    if (process.argv.includes("--open")) {
      openBrowser(`http://localhost:${config.port}`);
    }
  });
}

async function shutdown(signal) {
  console.log(`\n[server] ${signal} received, saving cache…`);
  try {
    await persist();
  } catch {
    /* ignore */
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

start().catch((error) => {
  console.error("Failed to start:", error);
  process.exit(1);
});
