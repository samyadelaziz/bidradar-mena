import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");
export const PUBLIC_DIR = path.join(ROOT, "public");
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, "data");
export const DB_FILE = path.join(DATA_DIR, "db.json");

function loadEnvFile() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    const key = m[1];
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile();

function num(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  port: num("PORT", 4700),
  autoSync: String(process.env.AUTO_SYNC ?? "1") !== "0",
  syncIntervalMin: Math.max(15, num("SYNC_INTERVAL_MIN", 180)),
  etimadWindow: Math.min(5, Math.max(2, num("ETIMAD_PUBLISH_WINDOW", 3))),
  detailBudget: Math.max(0, num("DETAIL_BUDGET", 24)),
  wbRows: Math.min(1000, Math.max(100, num("WB_ROWS", 1000))),
  requestTimeout: Math.max(8000, num("REQUEST_TIMEOUT", 45000)),
  minFit: 45,
};

export const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
