import { getConfig, loadDotEnv } from './config.js';
import { PgStore } from './db.js';

loadDotEnv();
const cfg = getConfig();
if (!cfg.databaseUrl) { console.error('DATABASE_URL (or DB_URL) is not set'); process.exit(1); }
const store = new PgStore(cfg.databaseUrl);
try {
  await store.ensureSchema();
  console.log('Migration complete: schema is up to date.');
} catch (e: any) {
  console.error('Migration failed:', e?.message || e);
  process.exitCode = 1;
} finally {
  await store.pool.end().catch(() => {});
}
