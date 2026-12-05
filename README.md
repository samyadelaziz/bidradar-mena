# BidRadar MENA

Tender intelligence for consulting engineering firms working across the Middle East, North Africa and the wider African continent — design, supervision, feasibility studies, project management, survey and technical assistance.

BidRadar pulls public procurement notices, normalises them into one schema, scores each notice for consulting-engineering relevance, and presents them in a fast single-page dashboard with a bid pipeline and CSV export.

![Node](https://img.shields.io/badge/node-%3E%3D20-3ad6bd) ![Dependencies](https://img.shields.io/badge/dependencies-0-e5ad4b)

---

## Quick start

```bash
cd "D:\Claude AI\open code\BidRadar MENA"
node server.js
```

Open <http://localhost:4700>.

The first launch starts a sync automatically (usually a few minutes, depending on the portal). To seed the cache before starting the server:

```bash
npm run sync
npm start
```

No `npm install` is required — the app uses only Node's standard library.

### Requirements

- Node.js 20 or newer
- Outbound HTTPS access to the procurement portals listed below

### Start it from this folder

On Windows, double-click `start.bat`. It starts the server and opens the app in your default browser. From a terminal:

```bash
cd "D:\Claude AI\open code\BidRadar MENA"
node server.js --open
```

Use `node server.js` if you want the server without opening a browser. On macOS or Linux, run `./start.sh` (or `sh start.sh`); it also opens the browser.

### Copy it to another device

1. Stop the server first (`Ctrl+C`) so `data/db.json` is not being written.
2. Copy the entire `BidRadar MENA` folder — it is self-contained.
3. Install Node.js 20 or newer on the other device.
4. Start it with `start.bat` (Windows), `./start.sh` (macOS/Linux), or `node server.js`.
5. No `npm install` is needed.

`data/db.json` holds the cached tenders and the bid pipeline. Keep it to carry the data across; delete it before copying for a clean first run. Copy `.env.example` to `.env` only if you need to change the port, sync interval or publish window.

---

## What it does

- **Live ingestion** — Etimad (Saudi Arabia), World Bank consulting notices, UNDP, UNGM (UN agencies, MENA), Qatar Monaqasat, Morocco Marches Publics, EBRD, South Africa eTenders, Bahrain Tender Board and TED (EU-funded external tenders), refreshed on a schedule.
- **Relevance scoring** — a keyword and scope classifier tuned for design, supervision, studies, PM, survey, inspection and advisory work, with penalties for goods, works-only, software, soft services and individual-consultant roles.
- **Full tender records** — client, reference, country/region/city, sector, category, publication and submission dates, fees, contract duration, guarantees, submission method, contact details, scope text and the official link.
- **Dashboard** — engineering match count, strong fits, closing-this-week pressure, country and scope mix.
- **Opportunities feed** — search, fit threshold, deadline window, country/category/source filters, shortlist, sorting, pagination and CSV export.
- **Bid pipeline** — drag-and-drop stages (watching → preparing → submitted → won/lost) with notes, persisted locally.
- **Source directory** — status and counts for live feeds, plus a curated list of official portals that require registration or JavaScript and are therefore not scraped.
- **Dark/light theme**, responsive layout and keyboard search (`/`).

---

## Data sources

| Source | Coverage | Method | Notes |
| --- | --- | --- | --- |
| **Etimad** | Saudi government tenders | Public visitor JSON feed + HTML detail pages | Two passes: consulting-professions activity (one month) plus the general weekly feed. Scope, fees, duration, guarantee, submission method, region/city |
| **World Bank** | MENA & Africa consulting-services notices | Open procurement API (`search.worldbank.org`) | Contact details, budget, project, sector |
| **UNDP / UN agencies** | MENA & Africa offices | Public procurement notice pages | Overview text and document links |
| **UNGM** | UN agencies in MENA & Africa countries | Public search endpoint (`ungm.org/Public/Notice/Search`) | Filtered to MENA & Africa beneficiary countries; description, contact, reference, notice type |
| **Monaqasat** | Qatar government tenders | Public listing + detail pages | Scope, bond, documents value, ministry, closing date, activities, special conditions |
| **Marches Publics** | Morocco public consultations | Public listing + detail pages | Estimate, bond, deadline, public buyer, procedure, category, location, contact, documents (French) |
| **EBRD** | MENA EBRD-financed projects | Public notice search + detail pages | Egypt, Jordan, Lebanon, Morocco, Tunisia, West Bank/Gaza, Turkey; project, client, method, sector, contact |
| **eTenders South Africa** | South African national, provincial and municipal tenders | Public paginated JSON feed + detail JSON | Engineering, infrastructure, panel and consulting notices; client, contact, province, delivery address |
| **Bahrain Tender Board** | Bahrain government tenders and pre-qualifications | Public tender web service + detail pages | Scope, CPV classification, bond, tender fees, contract duration, opening date, contact |
| **TED — EU external** | EU-funded projects in Africa and MENA | TED open search API (`api.ted.europa.eu/v3`) | Engineering and consultancy CPV groups, buyer, country, estimated value and deadline where published |

The other Gulf, Levant and North African portals (Kuwait CAPT, Oman eTendering, UAE federal/Abu Dhabi, Jordan GTD, Egypt eTenders, Turkey EKAP, Tunisia TUNEPS, Algeria, Libya, Sudan, IsDB, Arab Fund, ADB and others) are listed in **Sources** for direct checking. They sit behind registration, Cloudflare or client-side rendering, so they are not ingested automatically.

### Country coverage

The classifier recognises **67 countries**: all **22 Arab states** (Egypt, Saudi Arabia, UAE, Qatar, Kuwait, Oman, Bahrain, Jordan, Lebanon, Iraq, Syria, Palestine, Yemen, Libya, Tunisia, Algeria, Morocco, Sudan, Djibouti, Mauritania, Somalia, Comoros), Turkey, and **sub-Saharan Africa** across West, East, Central and Southern Africa (Nigeria, Kenya, Tanzania, Uganda, Ethiopia, Rwanda, Burundi, South Sudan, Mozambique, Malawi, Zambia, Zimbabwe, South Africa, Botswana, Namibia, Angola, Cameroon, Chad, Central African Republic, DR Congo, Republic of Congo, Gabon, Equatorial Guinea, São Tomé and Príncipe, Ghana, Senegal, Mali, Niger, Burkina Faso, Benin, Togo, Ivory Coast, Sierra Leone, Liberia, Guinea, Guinea-Bissau, Gambia, Cape Verde, Madagascar, Seychelles, Mauritius, Eswatini, Lesotho…). Country aliases are matched in English, French and Arabic. Region groups: **GCC, Levant, North Africa, Africa, Other MENA**.

### Contacts, budget and construction fields

Contacts (name, title, organisation, email, phone, address) and estimated **budget** are extracted where the source publishes them, nothing is invented, and `toListItem` keeps `contact`. CSV export includes contact and construction columns.

Additional nullable **construction & engineering-consulting fields** (`lib/construction.js`, 54 fields, filled only when readable):
- scope & deliverables; **design / supervision / construction / PMC scope**; **HSE**; **QA/QC**
- contract type, procurement method, procurement stage, lot, number of lots, contract duration, contract start/end, warranty, defects liability, retention
- estimated value / budget, currency, funding, funding agency
- **bid bond**, bid-bond amount/currency, initial guarantee, **performance bond**, guarantee
- submission method, submission address, submission deadline, opening address
- site visit (required/date/address), **pre-bid conference**, pre-bid deadline/address, eligibility
- location, city, region, **project name**, **project ID**, programme

**Sectors** — 32 categories, including construction & engineering sectors: Construction & civil works, Structural engineering, Geotechnical & foundations, Roads & highways, Bridges & tunnels, Rail & transit, Airports & aviation, Ports & maritime, Drainage & flood control, Power generation, Renewable energy, Transmission & distribution, Building construction, Housing & real estate, Industrial & manufacturing, Maritime & offshore, Mining & quarrying, Tunnelling & underground, plus water, transport, energy, oil & gas, health, education, buildings, urban planning, ICT, environment, tourism, industry, agriculture, security.

### Relevance scoring

Each notice gets a 0–100 fit score. Scope words in the title and activity carry the most weight; description-only signals count for less. Goods, construction-execution, software, soft-services, training and individual-consultant notices are pushed down. A score of 45 or more is treated as a consulting-engineering match; 75+ is a strong fit.

Arabic is matched word by word (with common prefixes such as وال/بال/ال removed) so a client called “هيئة المساحة” is not treated as a survey scope and “تخطيط القلب” (ECG) is not treated as planning. Client names never feed scope matching. Supply-led titles — including software licences, subscriptions and spare parts — are penalised even when they mention design or testing, and a notice with no design/supervision/study/PM scope is capped below the match threshold.

The same cap applies to administrative, financial and “other consulting” activity buckets when the title carries no engineering signal, and to human-capital, governance, crisis-management, award and community-competition programmes. This keeps HR studies, asset-valuation work and grant competitions out of the default feed.

The classifier understands English, Arabic and French scope vocabulary. Scores are a prioritisation aid, not a bid decision.

---

## Configuration

Copy `.env.example` to `.env` and adjust:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4700` | HTTP port |
| `AUTO_SYNC` | `1` | Background sync on/off |
| `SYNC_INTERVAL_MIN` | `180` | Minutes between automatic syncs (minimum 15) |
| `ETIMAD_PUBLISH_WINDOW` | `3` | Etimad publish window: 2 = 2 days, 3 = 1 week, 4 = 1 month, 5 = 3 months |
| `DETAIL_BUDGET` | `24` | Max tender detail pages fetched per sync across all sources |
| `WB_ROWS` | `1000` | World Bank rows requested per sync |
| `REQUEST_TIMEOUT` | `45000` | Per-request timeout in milliseconds |

Data is stored in `data/db.json`. Delete that file to start from scratch. Pipeline entries live in the same file under `pipeline`.

---

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness, uptime, cached tender count |
| `GET` | `/api/bootstrap` | Full UI payload: tenders, stats, pipeline, sources, portals, config |
| `GET` | `/api/status` | Sync progress, source status, counts |
| `GET` | `/api/tenders?q=&country=&source=&fit=` | Filtered tender list |
| `GET` | `/api/tenders/:id?full=1` | Tender detail, enriched on demand |
| `POST` | `/api/tenders/:id/refresh` | Force-refresh detail from the source |
| `POST` | `/api/refresh` | Start a background sync |
| `GET` | `/api/pipeline` | Pipeline entries |
| `PUT` | `/api/pipeline/:id` | Set stage/notes (`watching`, `preparing`, `submitted`, `won`, `lost`) |
| `DELETE` | `/api/pipeline/:id` | Remove from pipeline |

---

## Deploy to a live host

GitHub can store and version the app but cannot serve a Node.js server on GitHub Pages. The repo is pushed to GitHub; connect it to a Node host. No build step and no `npm install` are needed (zero-dependency Node 20).

### Render (recommended)

- `render.yaml` at repo root is a Render blueprint.
- In the Render dashboard: **New → Blueprint**, choose this repo. It sets `node server.js`, `PORT`, `AUTO_SYNC`, `SYNC_INTERVAL_MIN`, `DETAIL_BUDGET`, health check `/api/health`, and a 1 GB persistent disk at `/data` with `DATA_DIR=/data`.
- Outbound HTTPS to procurement portals must be allowed.

### Railway / Vercel / Fly.io / any Node host

- Build: none. Start: `node server.js`. Node ≥ 20. Set `PORT`. 
- A `Procfile` (`web: node server.js`) is included for buildpacks.
- Set `DATA_DIR` to a persistent path; otherwise `data/db.json` resets on restart (the app re-syncs on startup).
- For Fly.io, add a persistent volume mounted at `/data` and set `DATA_DIR=/data`.
- Set env from `.env.example`; do **not** commit `.env` or secrets.

### GitHub Pages

Not suitable: the app needs the Node API. Push source here; deploy the Node server to a host above. A `.github/workflows/sync.yml` can run `node scripts/sync.js` on a schedule and commit a refreshed `data/db.json` if you want a static cache.

## Project layout

```
server.js                 HTTP server, API, static files, scheduler
lib/config.js             env config and paths
lib/http.js               HTTPS client with TLS-interception fallback
lib/text.js               HTML/text/date/Arabic helpers
lib/classify.js           country, sector, category and fit scoring
lib/construction.js        nullable construction & engineering-consulting fields
lib/store.js              JSON persistence, merge, pipeline, stats
lib/sync.js               provider orchestration and progress
lib/providers/            etimad.js, worldbank.js, undp.js, ungm.js, qatar.js, morocco.js, ebrd.js
lib/sources.js            live sources and official portal directory
scripts/sync.js           CLI seed command
public/                   no-build SPA (HTML, CSS, ES modules)
data/db.json              local cache (created on first sync)
```

---

## Notes and limitations

- **Etimad paging is sequential.** Jumping pages returns HTTP 400; the client restarts from page 1 and keeps what it has if the portal loses its place. Reading stops when a page adds no new tenders, because the portal sometimes serves repeats past the advertised page count.
- **Two Etimad passes.** A month of the “consulting professions” activity keeps consulting notices flowing even when the weekly general feed is dominated by supply contracts. The two result sets are de-duplicated by tender id.
- **Detail enrichment is budgeted.** Each sync fetches a limited number of detail pages across all sources so the app stays polite. Opening a tender in the UI enriches it on demand.
- **TLS interception.** Some corporate networks present a self-signed certificate chain. The custom HTTPS client verifies certificates first and only falls back for certificate errors, never for other TLS failures.
- **Not an official procurement channel.** Always verify deadlines, fees, eligibility, site visits and submission methods on the official portal before bidding. The app indexes public notices and does not submit bids.

---

## Legal

Procurement notices are public information. Respect each portal's terms of use and rate limits. This project is provided for research and business-development purposes without warranty; verify every opportunity at its source.
