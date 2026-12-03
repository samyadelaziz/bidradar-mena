import { loadDB, getDB, persist } from "../lib/store.js";
import { runSync } from "../lib/sync.js";

/**
 * Command-line sync. Useful for seeding the cache before the first start.
 *   npm run sync
 */
await loadDB();
const db = getDB();
console.log(`Syncing into ${db.tenders.length} cached tenders…`);

const result = await runSync("cli");
await persist();

const stats = db.meta.counts || {};
console.log("\nDone.");
console.log(JSON.stringify(result, null, 2));
console.log(`\nStored: ${db.tenders.length} tenders · ${stats.engineering ?? "?"} consulting-engineering matches`);
process.exit(0);
