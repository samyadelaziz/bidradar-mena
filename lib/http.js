import https from "node:https";
import http from "node:http";
import zlib from "node:zlib";
import { USER_AGENT, config } from "./config.js";

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

export class HttpError extends Error {
  constructor(message, status, url) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.url = url;
  }
}

const CERT_ERRORS = new Set([
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

/*
 * Reuse sockets between requests. The procurement portals are read sequentially,
 * and on networks that intercept TLS a fresh handshake per page can cost several
 * seconds. Keep-alive cuts a long sync from minutes to seconds.
 */
const AGENTS = {
  secure: new https.Agent({ keepAlive: true, keepAliveMsecs: 20000, maxSockets: 6 }),
  insecure: new https.Agent({ keepAlive: true, keepAliveMsecs: 20000, maxSockets: 6, rejectUnauthorized: false }),
  http: new http.Agent({ keepAlive: true, keepAliveMsecs: 20000, maxSockets: 6 }),
};

function decodeBody(buffer, encoding) {
  const enc = String(encoding || "").toLowerCase();
  try {
    if (enc.includes("br")) return zlib.brotliDecompressSync(buffer);
    if (enc.includes("gzip")) return zlib.gunzipSync(buffer);
    if (enc.includes("deflate")) return zlib.inflateSync(buffer);
  } catch {
    /* fall through to raw body */
  }
  return buffer;
}

function once(url, { method = "GET", headers = {}, timeout = 30000, maxBytes = 40 * 1024 * 1024, insecure = false, body = null } = {}) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(url);
    } catch (error) {
      reject(error);
      return;
    }

    const isHttps = target.protocol === "https:";
    const transport = isHttps ? https : http;
    const agent = isHttps ? (insecure ? AGENTS.insecure : AGENTS.secure) : AGENTS.http;

    const req = transport.request(
      target,
      {
        method,
        agent,
        rejectUnauthorized: !insecure,
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/json, text/html, text/plain, */*",
          "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
          "Accept-Encoding": "gzip, deflate, br",
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > maxBytes) {
            req.destroy(new Error("Response too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          const raw = Buffer.concat(chunks);
          const buffer = decodeBody(raw, res.headers["content-encoding"]);
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            buffer,
            text: buffer.toString("utf8"),
          });
        });
        res.on("error", reject);
      }
    );

    req.setTimeout(timeout, () => req.destroy(new Error(`Request timed out after ${timeout}ms`)));
    req.on("error", reject);
    if (body !== null && body !== undefined) req.end(body);
    else req.end();
  });
}

/**
 * HTTP GET with redirects, decompression and bounded retries.
 * If the environment intercepts TLS (common on corporate networks), the request
 * is retried once with certificate verification disabled for that request only.
 */
export async function request(url, options = {}) {
  const { retries = 2, timeout = config.requestTimeout, headers = {}, method = "GET", body = null } = options;
  let lastError;
  let insecure = false;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      let current = url;
      let currentMethod = method;
      let currentBody = body;
      for (let hop = 0; hop < 6; hop += 1) {
        const response = await once(current, { method: currentMethod, headers, timeout, insecure, body: currentBody });
        const location = response.headers.location;
        if (response.status >= 300 && response.status < 400 && location) {
          current = new URL(location, current).toString();
          if (response.status === 301 || response.status === 302 || response.status === 303) {
            if (currentMethod !== "GET" && currentMethod !== "HEAD") {
              currentMethod = "GET";
              currentBody = null;
            }
          }
          continue;
        }
        if (response.status < 200 || response.status >= 300) {
          throw new HttpError(`HTTP ${response.status} for ${current}`, response.status, current);
        }
        return response;
      }
      throw new Error(`Too many redirects for ${url}`);
    } catch (error) {
      lastError = error;
      if (error?.code && CERT_ERRORS.has(error.code) && !insecure) {
        insecure = true;
        attempt -= 1; // retry immediately without counting it
        continue;
      }
      const status = error?.status;
      if (status && status < 500 && status !== 429) break;
      if (attempt < retries) await sleep(900 * (attempt + 1));
    }
  }
  throw lastError;
}

export async function getText(url, options = {}) {
  const response = await request(url, options);
  return response.text;
}

export async function getJson(url, options = {}) {
  const text = await getText(url, options);
  const cleaned = text.replace(/^\uFEFF/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error(`Expected JSON from ${url}: ${cleaned.slice(0, 140)}`);
  }
}
