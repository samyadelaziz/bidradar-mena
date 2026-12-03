/* Thin client for the BidRadar JSON API.
 *
 * Works against the Node server (`/api/...`). If those endpoints are absent
 * (e.g. GitHub Pages / any static host), it transparently falls back to a
 * generated read-only snapshot: `data/bootstrap.json` + `data/status.json`.
 * Write actions (refresh, pipeline) degrade gracefully on static hosts.
 */

const STATIC_BOOTSTRAP = "data/bootstrap.json";
const STATIC_STATUS = "data/status.json";

let staticBoot = null;
let staticBase = "";

function detectBase() {
  if (typeof document === "undefined") return "";
  try {
    const url = new URL(".", document.baseURI || location.href);
    return url.pathname.replace(/\/+$/, "") + "/";
  } catch {
    return "";
  }
}

async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    const message = payload?.error || `Request failed (${res.status})`;
    throw new Error(message);
  }
  return payload;
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

function staticTender(id) {
  return (staticBoot?.tenders || []).find((t) => t.id === id) || null;
}

function basePath() {
  if (!staticBase) staticBase = detectBase();
  return staticBase;
}

export const api = {
  async bootstrap() {
    try {
      return await request("/api/bootstrap");
    } catch {
      // Static host fallback (GitHub Pages, S3, Netlify without functions…)
      staticBase = detectBase();
      staticBoot = await fetchJson(basePath() + STATIC_BOOTSTRAP);
      return staticBoot;
    }
  },

  async status() {
    try {
      return await request("/api/status");
    } catch {
      if (staticBoot) {
        return {
          syncing: false,
          progress: null,
          lastSync: staticBoot.sync?.lastSync || staticBoot.generatedAt || null,
          sources: staticBoot.sync?.sources || {},
          notes: [],
          counts: staticBoot.stats || {},
          intervalMinutes: staticBoot.config?.intervalMinutes,
          stats: staticBoot.stats || {},
        };
      }
      return fetchJson(basePath() + STATIC_STATUS);
    }
  },

  async tender(id, { full = false } = {}) {
    try {
      return await request(`/api/tenders/${encodeURIComponent(id)}${full ? "?full=1" : ""}`);
    } catch {
      const tender = staticTender(id) || (staticBoot?.tenders || []).find((t) => t.id === id) || null;
      return { tender };
    }
  },

  async refreshTender(id) {
    try {
      return await request(`/api/tenders/${encodeURIComponent(id)}/refresh`, { method: "POST" });
    } catch {
      return { tender: staticTender(id) };
    }
  },

  async refreshFeed() {
    try {
      return await request("/api/refresh", { method: "POST" });
    } catch {
      return { started: false, syncing: false, static: true };
    }
  },

  async setPipeline(id, body) {
    try {
      return await request(`/api/pipeline/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
    } catch {
      // Read-only static host: update in-memory state only.
      const now = new Date().toISOString();
      const entry = {
        tenderId: id,
        status: body?.status || "watching",
        notes: body?.notes || "",
        owner: body?.owner || "",
        updatedAt: now,
      };
      if (staticBoot) {
        const list = staticBoot.pipeline || (staticBoot.pipeline = []);
        const i = list.findIndex((p) => p.tenderId === id);
        if (i >= 0) list[i] = { ...list[i], ...entry };
        else list.push(entry);
      }
      return { entry, static: true };
    }
  },

  async removePipeline(id) {
    try {
      return await request(`/api/pipeline/${encodeURIComponent(id)}`, { method: "DELETE" });
    } catch {
      if (staticBoot?.pipeline) staticBoot.pipeline = staticBoot.pipeline.filter((p) => p.tenderId !== id);
      return { removed: true, static: true };
    }
  },
};
