import { createApp } from './app.js';
import { getConfig, loadDotEnv } from './config.js';
import { PgStore } from './db.js';
import { MemoryStore, type Store } from './store.js';
import { S3Storage } from './storage.js';
import { createMailer } from './mailer.js';

export function createProductionApp() {
  loadDotEnv();
  const cfg = getConfig();
  const store: Store = cfg.databaseUrl ? new PgStore(cfg.databaseUrl) : new MemoryStore();
  if (!cfg.databaseUrl) console.warn('DATABASE_URL not set: using in-memory store (data will not persist)');
  return createApp({
    store,
    storage: new S3Storage(cfg.s3),
    secret: cfg.sessionSecret,
    appUrl: cfg.appUrl,
    secureCookies: cfg.isProd || (cfg.appUrl?.startsWith('https://') ?? false),
    mailer: createMailer(cfg),
  });
}
