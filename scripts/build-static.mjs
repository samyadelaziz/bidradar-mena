/**
 * Build a static read-only snapshot for GitHub Pages / any static host.
 *
 * Outputs `public/data/bootstrap.json` + `public/data/status.json`, mirroring
 * `GET /api/bootstrap` and `GET /api/status`. The SPA's `api.js` falls back to
 * these when `/api/...` is not available. Nothing is invented; data comes from
 * `data/db.json`. `data/*.json` cache files are gitignored; this writes into
 * `public/`, which is committed / deployed.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { config } from "../lib/config.js";
import { loadDB, getDB, computeStats, computeProjectStats, toListItem } from "../lib/store.js";
import { syncStatus } from "../lib/sync.js";
import { liveSources, officialPortals } from "../lib/sources.js";
import { projectsSource } from "../lib/providers/projects.js";
import { COUNTRIES, CATEGORIES } from "../lib/classify.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public", "data");

await loadDB();
const db = getDB();
const stats = computeStats(db.tenders, db.pipeline);

const ordered = [...db.tenders].sort(
  (a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0)
);

const tenders = ordered.slice(0, 6000).map(toListItem);

const projects = (db.projects || []).slice(0, 1500);
const projectStats = computeProjectStats(projects);

const bootstrap = {
  generatedAt: new Date().toISOString(),
  tenders,
  projects,
  projectStats,
  stats,
  pipeline: db.pipeline || [],
  sync: syncStatus(),
  config: {
    minFit: config.minFit,
    intervalMinutes: config.syncIntervalMin,
    autoSync: false,
    detailBudget: config.detailBudget,
    static: true,
  },
  liveSources,
  projectSource: projectsSource,
  officialPortals,
  countries: COUNTRIES.map(({ code, name, region }) => ({ code, name, region })),
  categories: CATEGORIES,
};

const status = { ...syncStatus(), stats, projectStats, syncing: false, progress: null };

await mkdir(OUT, { recursive: true });
await writeFile(path.join(OUT, "bootstrap.json"), JSON.stringify(bootstrap), "utf8");
await writeFile(path.join(OUT, "status.json"), JSON.stringify(status), "utf8");

console.log(`[build-static] ${tenders.length} tenders -> public/data/bootstrap.json`);
console.log(`[build-static] ${stats.engineering} matches, ${stats.countries} countries, ${stats.total} total`);
