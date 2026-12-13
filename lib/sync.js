import { config } from "./config.js";
import { sleep } from "./http.js";
import {
  getDB,
  mergeTenders,
  persist,
  pruneTenders,
  computeStats,
  setProjects,
} from "./store.js";
import { fetchListing, mapEtimadTender, enrichEtimad } from "./providers/etimad.js";
import { fetchWorldBank } from "./providers/worldbank.js";
import { fetchUndp, enrichUndp } from "./providers/undp.js";
import { fetchUngm, enrichUngm } from "./providers/ungm.js";
import { fetchQatar, enrichQatar } from "./providers/qatar.js";
import { fetchMorocco, enrichMorocco } from "./providers/morocco.js";
import { fetchEbrd, enrichEbrd } from "./providers/ebrd.js";
import { fetchSouthAfrica, enrichSouthAfrica } from "./providers/southafrica.js";
import { fetchBahrain, enrichBahrain } from "./providers/bahrain.js";
import { fetchTed } from "./providers/ted.js";
import { fetchIsdb } from "./providers/isdb.js";
import { fetchProjects } from "./providers/projects.js";
import { fitLabel } from "./classify.js";

let currentRun = null;

function setProgress(patch) {
  const db = getDB();
  db.meta.progress = { ...(db.meta.progress || {}), ...patch, at: new Date().toISOString() };
}

function setSource(id, patch) {
  const db = getDB();
  db.meta.sources = db.meta.sources || {};
  db.meta.sources[id] = { ...(db.meta.sources[id] || {}), ...patch };
}

function note(message) {
  const db = getDB();
  db.meta.notes = [message, ...(db.meta.notes || [])].slice(0, 25);
}

async function enrichBatch(tenders, budget, enricher, label) {
  if (budget <= 0) return 0;
  const staleMs = 6 * 86_400_000;
  const targets = tenders
    .filter((t) => (t.relevance || 0) >= config.minFit && (!t.detailAt || Date.now() - new Date(t.detailAt).getTime() > staleMs))
    .sort((a, b) => {
      const byFit = (b.relevance || 0) - (a.relevance || 0);
      if (byFit !== 0) return byFit;
      return new Date(a.deadline || 0) - new Date(b.deadline || 0);
    })
    .slice(0, budget);

  let done = 0;
  for (const tender of targets) {
    setProgress({ message: `Loading full details — ${label} (${done + 1}/${targets.length})` });
    try {
      const enriched = await enricher(tender);
      Object.assign(tender, enriched);
      done += 1;
    } catch {
      /* a single detail failure must not stop the sync */
    }
    await sleep(400);
  }
  return done;
}

async function doSync(reason = "manual") {
  const db = getDB();
  db.meta.syncing = true;
  db.meta.lastAttempt = new Date().toISOString();
  setProgress({ phase: "starting", message: "Starting sync…", pct: 1, reason });

  const summary = { reason, startedAt: new Date().toISOString(), providers: {} };

  /* ---------------- Etimad (Saudi Arabia) ---------------- */
  const detailTotal = Math.max(0, config.detailBudget);
  const etimadBudget = Math.max(6, Math.round(detailTotal * 0.5));
  setSource("etimad", { status: "syncing", error: null });
  try {
    const hasEtimadData = db.tenders.some((t) => t.source === "etimad");
    // A one-week seed is a good balance between coverage and first-run time.
    const publishWindow = hasEtimadData ? config.etimadWindow : Math.max(3, config.etimadWindow);
    setProgress({ phase: "etimad", message: "Reading Etimad (Saudi Arabia) tenders…", pct: 8 });
    const started = Date.now();

    // Etimad's "consulting professions" activity (16) is small but precise.
    // Read a month of it so consulting notices are not buried by supply
    // contracts in the general weekly feed.
    let consultingRows = [];
    try {
      const consulting = await fetchListing({
        publishWindow: Math.max(4, publishWindow),
        maxPages: 6,
        activityId: 16,
        onProgress: ({ page, count }) =>
          setProgress({
            phase: "etimad",
            message: `Reading Etimad consulting notices — page ${page} (${count} collected)`,
            pct: 5,
          }),
      });
      consultingRows = consulting.rows;
    } catch (error) {
      console.error("[sync] Etimad consulting pass failed:", error.message);
    }

    const listing = await fetchListing({
      publishWindow,
      maxPages: 65,
      onProgress: ({ page, pages, count, warning }) => {
        const pct = pages ? 8 + Math.min(22, Math.round((page / pages) * 22)) : 12;
        setProgress({
          phase: "etimad",
          message: warning
            ? warning
            : `Reading Etimad tenders — page ${page}${pages ? ` of ${pages}` : ""} (${count} collected)`,
          pct,
        });
      },
    });

    // Deduplicate across the consulting and general passes.
    const mergedRows = new Map();
    for (const row of [...consultingRows, ...listing.rows]) {
      if (row && row.tenderId) mergedRows.set(row.tenderId, row);
    }
    const rows = [...mergedRows.values()];

    const nowIso = new Date().toISOString();
    const mapped = rows
      .map((row) => mapEtimadTender(row, nowIso))
      .filter((t) => {
        if (!t.deadline) return true;
        return new Date(t.deadline).getTime() >= Date.now() - 86_400_000;
      });

    const details = await enrichBatch(mapped, etimadBudget, enrichEtimad, "Etimad");

    mergeTenders(mapped);
    const engineering = mapped.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.etimad = {
      fetched: mapped.length,
      engineering,
      details,
      pages: listing.pagesRead,
      window: publishWindow,
      consulting: consultingRows.length,
    };
    setSource("etimad", {
      id: "etimad",
      name: "Etimad",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: mapped.length,
      engineering,
      window: publishWindow,
      pages: listing.pagesRead,
      consulting: consultingRows.length,
    });
    setProgress({ phase: "etimad-done", message: `Etimad: ${mapped.length} open tenders collected`, pct: 32 });
  } catch (error) {
    console.error("[sync] Etimad failed:", error.message);
    setSource("etimad", {
      id: "etimad",
      name: "Etimad",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`Etimad sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.etimad = { error: String(error.message || error) };
  }

  /* ---------------- World Bank ---------------- */
  setSource("worldbank", { status: "syncing", error: null });
  try {
    setProgress({ phase: "worldbank", message: "Reading World Bank consulting notices…", pct: 40 });
    const started = Date.now();
    const result = await fetchWorldBank({
      onProgress: ({ count }) => {
        if (count) setProgress({ message: `World Bank: ${count} MENA consulting notices`, pct: 50 });
      },
    });
    mergeTenders(result.tenders);
    const engineering = result.tenders.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.worldbank = { fetched: result.tenders.length, engineering, scanned: result.scanned };
    setSource("worldbank", {
      id: "worldbank",
      name: "World Bank",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.tenders.length,
      engineering,
      scanned: result.scanned,
    });
    setProgress({ phase: "worldbank-done", message: `World Bank: ${result.tenders.length} MENA notices`, pct: 56 });
  } catch (error) {
    console.error("[sync] World Bank failed:", error.message);
    setSource("worldbank", {
      id: "worldbank",
      name: "World Bank",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`World Bank sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.worldbank = { error: String(error.message || error) };
  }

  /* ---------------- UNDP ---------------- */
  const undpBudget = Math.max(1, Math.round(detailTotal * 0.1));
  const ungmBudget = Math.max(1, Math.round(detailTotal * 0.15));
  const qatarBudget = Math.max(1, Math.round(detailTotal * 0.08));
  const moroccoBudget = Math.max(1, Math.round(detailTotal * 0.08));
  const ebrdBudget = Math.max(1, Math.round(detailTotal * 0.09));
  const southAfricaBudget = Math.max(1, Math.round(detailTotal * 0.06));
  const bahrainBudget = Math.max(1, Math.round(detailTotal * 0.1));
  setSource("undp", { status: "syncing", error: null });
  try {
    setProgress({ phase: "undp", message: "Reading UNDP procurement notices…", pct: 62 });
    const started = Date.now();
    const result = await fetchUndp({
      onProgress: ({ count }) => {
        if (count) setProgress({ message: `UNDP: ${count} MENA notices`, pct: 68 });
      },
    });
    const details = await enrichBatch(result.tenders, undpBudget, enrichUndp, "UNDP");
    mergeTenders(result.tenders);
    const engineering = result.tenders.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.undp = { fetched: result.tenders.length, engineering, details, scanned: result.scanned };
    setSource("undp", {
      id: "undp",
      name: "UNDP / UN agencies",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.tenders.length,
      engineering,
      scanned: result.scanned,
    });
    setProgress({ phase: "undp-done", message: `UNDP: ${result.tenders.length} MENA notices`, pct: 78 });
  } catch (error) {
    console.error("[sync] UNDP failed:", error.message);
    setSource("undp", {
      id: "undp",
      name: "UNDP / UN agencies",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`UNDP sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.undp = { error: String(error.message || error) };
  }

  /* ---------------- UNGM (UN agencies, MENA) ---------------- */
  setSource("ungm", { status: "syncing", error: null });
  try {
    setProgress({ phase: "ungm", message: "Reading UNGM procurement notices…", pct: 80 });
    const started = Date.now();
    const result = await fetchUngm({
      onProgress: ({ message, count }) => {
        if (count) setProgress({ message, pct: 84 });
        else if (message) setProgress({ message, pct: 81 });
      },
    });
    const details = await enrichBatch(result.tenders, ungmBudget, enrichUngm, "UNGM");
    mergeTenders(result.tenders);
    const engineering = result.tenders.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.ungm = { fetched: result.tenders.length, engineering, details, scanned: result.scanned };
    setSource("ungm", {
      id: "ungm",
      name: "UNGM",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.tenders.length,
      engineering,
      scanned: result.scanned,
      details,
    });
    setProgress({ phase: "ungm-done", message: `UNGM: ${result.tenders.length} MENA notices`, pct: 84 });
  } catch (error) {
    console.error("[sync] UNGM failed:", error.message);
    setSource("ungm", {
      id: "ungm",
      name: "UNGM",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`UNGM sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.ungm = { error: String(error.message || error) };
  }

  /* ---------------- Qatar Monaqasat ---------------- */
  setSource("qatar", { status: "syncing", error: null });
  try {
    setProgress({ phase: "qatar", message: "Reading Qatar Monaqasat tenders…", pct: 85 });
    const started = Date.now();
    const result = await fetchQatar({
      onProgress: ({ message, count }) => {
        if (count) setProgress({ message, pct: 88 });
        else if (message) setProgress({ message, pct: 86 });
      },
    });
    const details = await enrichBatch(result.tenders, qatarBudget, enrichQatar, "Qatar");
    mergeTenders(result.tenders);
    const engineering = result.tenders.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.qatar = { fetched: result.tenders.length, engineering, details, scanned: result.scanned };
    setSource("qatar", {
      id: "qatar",
      name: "Monaqasat",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.tenders.length,
      engineering,
      scanned: result.scanned,
      details,
    });
    setProgress({ phase: "qatar-done", message: `Qatar: ${result.tenders.length} notices`, pct: 88 });
  } catch (error) {
    console.error("[sync] Qatar failed:", error.message);
    setSource("qatar", {
      id: "qatar",
      name: "Monaqasat",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`Qatar sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.qatar = { error: String(error.message || error) };
  }

  /* ---------------- Morocco Marches Publics ---------------- */
  setSource("morocco", { status: "syncing", error: null });
  try {
    setProgress({ phase: "morocco", message: "Reading Morocco Marches Publics tenders…", pct: 89 });
    const started = Date.now();
    const result = await fetchMorocco({
      onProgress: ({ message, count }) => {
        if (count) setProgress({ message, pct: 92 });
        else if (message) setProgress({ message, pct: 90 });
      },
    });
    const details = await enrichBatch(result.tenders, moroccoBudget, enrichMorocco, "Morocco");
    mergeTenders(result.tenders);
    const engineering = result.tenders.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.morocco = { fetched: result.tenders.length, engineering, details, scanned: result.scanned };
    setSource("morocco", {
      id: "morocco",
      name: "Marches Publics",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.tenders.length,
      engineering,
      scanned: result.scanned,
      details,
    });
    setProgress({ phase: "morocco-done", message: `Morocco: ${result.tenders.length} notices`, pct: 92 });
  } catch (error) {
    console.error("[sync] Morocco failed:", error.message);
    setSource("morocco", {
      id: "morocco",
      name: "Marches Publics",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`Morocco sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.morocco = { error: String(error.message || error) };
  }

  /* ---------------- EBRD ---------------- */
  setSource("ebrd", { status: "syncing", error: null });
  try {
    setProgress({ phase: "ebrd", message: "Reading EBRD procurement notices…", pct: 93 });
    const started = Date.now();
    const result = await fetchEbrd({
      onProgress: ({ message, count }) => {
        if (count) setProgress({ message, pct: 96 });
        else if (message) setProgress({ message, pct: 94 });
      },
    });
    const details = await enrichBatch(result.tenders, ebrdBudget, enrichEbrd, "EBRD");
    mergeTenders(result.tenders);
    const engineering = result.tenders.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.ebrd = { fetched: result.tenders.length, engineering, details, scanned: result.scanned };
    setSource("ebrd", {
      id: "ebrd",
      name: "EBRD",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.tenders.length,
      engineering,
      scanned: result.scanned,
      details,
    });
    setProgress({ phase: "ebrd-done", message: `EBRD: ${result.tenders.length} MENA notices`, pct: 96 });
  } catch (error) {
    console.error("[sync] EBRD failed:", error.message);
    setSource("ebrd", {
      id: "ebrd",
      name: "EBRD",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`EBRD sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.ebrd = { error: String(error.message || error) };
  }

  /* ---------------- South Africa eTenders ---------------- */
  setSource("southafrica", { status: "syncing", error: null });
  try {
    setProgress({ phase: "southafrica", message: "Reading South Africa eTenders…", pct: 96 });
    const started = Date.now();
    const result = await fetchSouthAfrica({
      maxPages: 12,
      onProgress: ({ message, count }) => {
        if (count) setProgress({ message: `South Africa: ${count} engineering notices`, pct: 97 });
        else if (message) setProgress({ message, pct: 96 });
      },
    });
    const details = await enrichBatch(result.tenders, southAfricaBudget, enrichSouthAfrica, "South Africa");
    mergeTenders(result.tenders);
    const engineering = result.tenders.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.southafrica = { fetched: result.tenders.length, engineering, details, scanned: result.scanned, pages: result.pages };
    setSource("southafrica", {
      id: "southafrica",
      name: "eTenders South Africa",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.tenders.length,
      engineering,
      scanned: result.scanned,
      pages: result.pages,
      details,
    });
    setProgress({ phase: "southafrica-done", message: `South Africa: ${result.tenders.length} notices`, pct: 97 });
  } catch (error) {
    console.error("[sync] South Africa failed:", error.message);
    setSource("southafrica", {
      id: "southafrica",
      name: "eTenders South Africa",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`South Africa sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.southafrica = { error: String(error.message || error) };
  }

  /* ---------------- Bahrain Tender Board ---------------- */
  setSource("bahrain", { status: "syncing", error: null });
  try {
    setProgress({ phase: "bahrain", message: "Reading Bahrain Tender Board…", pct: 97 });
    const started = Date.now();
    const result = await fetchBahrain({
      maxPages: 12,
      onProgress: ({ message, count }) => {
        if (count) setProgress({ message: `Bahrain: ${count} open tenders`, pct: 98 });
        else if (message) setProgress({ message, pct: 97 });
      },
    });
    const details = await enrichBatch(result.tenders, bahrainBudget, enrichBahrain, "Bahrain");
    mergeTenders(result.tenders);
    const engineering = result.tenders.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.bahrain = { fetched: result.tenders.length, engineering, details, scanned: result.scanned, pages: result.pages };
    setSource("bahrain", {
      id: "bahrain",
      name: "Bahrain Tender Board",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.tenders.length,
      engineering,
      scanned: result.scanned,
      pages: result.pages,
      details,
    });
    setProgress({ phase: "bahrain-done", message: `Bahrain: ${result.tenders.length} open tenders`, pct: 98 });
  } catch (error) {
    console.error("[sync] Bahrain failed:", error.message);
    setSource("bahrain", {
      id: "bahrain",
      name: "Bahrain Tender Board",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`Bahrain sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.bahrain = { error: String(error.message || error) };
  }

  /* ---------------- TED — EU external tenders ---------------- */
  setSource("ted", { status: "syncing", error: null });
  try {
    setProgress({ phase: "ted", message: "Reading TED — EU external tenders…", pct: 98 });
    const started = Date.now();
    const result = await fetchTed({
      maxPages: 1,
      onProgress: ({ message, count }) => {
        if (count) setProgress({ message: `TED: ${count} EU-funded notices`, pct: 99 });
        else if (message) setProgress({ message, pct: 98 });
      },
    });
    mergeTenders(result.tenders);
    const engineering = result.tenders.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.ted = { fetched: result.tenders.length, engineering, scanned: result.scanned, pages: result.pages };
    setSource("ted", {
      id: "ted",
      name: "TED — EU external tenders",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.tenders.length,
      engineering,
      scanned: result.scanned,
      pages: result.pages,
      details: 0,
    });
    setProgress({ phase: "ted-done", message: `TED: ${result.tenders.length} EU-funded notices`, pct: 99 });
  } catch (error) {
    console.error("[sync] TED failed:", error.message);
    setSource("ted", {
      id: "ted",
      name: "TED — EU external tenders",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`TED sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.ted = { error: String(error.message || error) };
  }

  /* ---------------- IsDB project procurement ---------------- */
  setSource("isdb", { status: "syncing", error: null });
  try {
    setProgress({ phase: "isdb", message: "Reading IsDB project procurement…", pct: 99 });
    const started = Date.now();
    const result = await fetchIsdb({
      onProgress: ({ message, count }) => {
        if (count) setProgress({ message: `IsDB: ${count} open notices`, pct: 99 });
        else if (message) setProgress({ message, pct: 99 });
      },
    });
    mergeTenders(result.tenders);
    const engineering = result.tenders.filter((t) => t.relevance >= config.minFit).length;
    summary.providers.isdb = { fetched: result.tenders.length, engineering, scanned: result.scanned, pages: result.pages };
    setSource("isdb", {
      id: "isdb",
      name: "IsDB project procurement",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.tenders.length,
      engineering,
      scanned: result.scanned,
      pages: result.pages,
      details: result.tenders.length,
    });
    setProgress({ phase: "isdb-done", message: `IsDB: ${result.tenders.length} open notices`, pct: 99 });
  } catch (error) {
    console.error("[sync] IsDB failed:", error.message);
    setSource("isdb", {
      id: "isdb",
      name: "IsDB project procurement",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`IsDB sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.isdb = { error: String(error.message || error) };
  }

  /* ---------------- World Bank project pipeline ---------------- */
  setSource("projects", { status: "syncing", error: null });
  try {
    setProgress({ phase: "projects", message: "Reading World Bank project pipeline…", pct: 99 });
    const started = Date.now();
    const result = await fetchProjects({
      onProgress: ({ count }) => {
        if (count) setProgress({ message: `New projects: ${count} recent approvals`, pct: 99 });
      },
    });
    setProjects(result.projects);
    summary.providers.projects = { fetched: result.projects.length, scanned: result.scanned };
    setSource("projects", {
      id: "projects",
      name: "World Bank projects",
      status: "ok",
      error: null,
      lastSync: new Date().toISOString(),
      durationMs: Date.now() - started,
      fetched: result.projects.length,
      stored: result.projects.length,
      scanned: result.scanned,
    });
    setProgress({ phase: "projects-done", message: `New projects: ${result.projects.length} recent approvals`, pct: 99 });
  } catch (error) {
    console.error("[sync] Projects failed:", error.message);
    setSource("projects", {
      id: "projects",
      name: "World Bank projects",
      status: "error",
      error: String(error.message || error).slice(0, 300),
      lastAttempt: new Date().toISOString(),
    });
    note(`Projects sync failed: ${String(error.message || error).slice(0, 160)}`);
    summary.providers.projects = { error: String(error.message || error) };
  }

  /* ---------------- Finish ---------------- */
  pruneTenders();
  db.meta.lastSync = new Date().toISOString();
  db.meta.syncing = false;
  db.meta.progress = null;

  const stats = computeStats(db.tenders, db.pipeline);
  db.meta.counts = stats;

  // Keep per-source engineering counts representative of what is stored.
  for (const [id, source] of Object.entries(db.meta.sources || {})) {
    const stored = db.tenders.filter((t) => t.source === id && t.relevance >= config.minFit);
    source.stored = stored.length;
  }

  summary.finishedAt = new Date().toISOString();
  summary.stats = { total: stats.total, engineering: stats.engineering, countries: stats.countries };
  console.log(
    `[sync] ${reason} complete — ${stats.total} tenders stored, ` +
      `${stats.engineering} consulting-engineering matches, ${stats.countries} countries`
  );
  await persist();
  return summary;
}

export function runSync(reason = "manual") {
  if (currentRun) return currentRun;
  currentRun = doSync(reason)
    .catch((error) => {
      console.error("[sync] fatal:", error);
      const db = getDB();
      db.meta.syncing = false;
      db.meta.progress = null;
      note(`Sync failed: ${String(error.message || error).slice(0, 200)}`);
      return { error: String(error.message || error) };
    })
    .finally(() => {
      currentRun = null;
    });
  return currentRun;
}

export function isSyncing() {
  return Boolean(currentRun) || Boolean(getDB()?.meta?.syncing);
}

export function syncStatus() {
  const db = getDB();
  const sources = {};
  for (const [id, source] of Object.entries(db.meta.sources || {})) {
    sources[id] = {
      ...source,
      stored: db.tenders.filter((t) => t.source === id && (t.relevance || 0) >= config.minFit).length,
    };
  }
  return {
    syncing: isSyncing(),
    progress: db.meta.progress || null,
    lastSync: db.meta.lastSync || null,
    lastAttempt: db.meta.lastAttempt || null,
    sources,
    notes: db.meta.notes || [],
    counts: computeStats(db.tenders, db.pipeline),
    intervalMinutes: config.syncIntervalMin,
    fitLabels: { 75: fitLabel(75) },
  };
}
