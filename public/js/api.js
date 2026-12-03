/* Thin client for the BidRadar JSON API. */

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

export const api = {
  bootstrap() {
    return request("/api/bootstrap");
  },
  status() {
    return request("/api/status");
  },
  tender(id, { full = false } = {}) {
    return request(`/api/tenders/${encodeURIComponent(id)}${full ? "?full=1" : ""}`);
  },
  refreshTender(id) {
    return request(`/api/tenders/${encodeURIComponent(id)}/refresh`, { method: "POST" });
  },
  refreshFeed() {
    return request("/api/refresh", { method: "POST" });
  },
  setPipeline(id, body) {
    return request(`/api/pipeline/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  },
  removePipeline(id) {
    return request(`/api/pipeline/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};
