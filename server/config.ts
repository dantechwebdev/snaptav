import fs from 'node:fs';
import path from 'node:path';

/** Minimal .env loader for local dev (no dotenv dep). No-op on Vercel. Never logs values. */
export function loadDotEnv(): void {
  try {
    const file = path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(file)) return;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
  } catch { /* ignore */ }
}

const pick = (...names: string[]) => { for (const n of names) if (process.env[n]) return process.env[n]; return undefined; };

export interface Config {
  databaseUrl?: string;
  sessionSecret: string;
  appUrl?: string;
  s3: { accessKeyId?: string; secretAccessKey?: string; endpoint?: string; region: string; bucket?: string };
  smtp: { host?: string; port: number; user?: string; pass?: string; from?: string };
  isProd: boolean;
}

export function getConfig(): Config {
  return {
    databaseUrl: pick('DATABASE_URL', 'DB_URL'),
    sessionSecret: pick('SESSION_SECRET', 'JWT_SECRET') || 'dev-only-insecure-secret-change-me',
    appUrl: pick('APP_URL')?.replace(/\/$/, ''),
    s3: {
      accessKeyId: pick('AWS_ACCESS_KEY_ID', 'S3_ACCESS_KEY_ID'),
      secretAccessKey: pick('AWS_SECRET_ACCESS_KEY', 'S3_SECRET_ACCESS_KEY'),
      endpoint: pick('AWS_ENDPOINT_URL_S3', 'S3_ENDPOINT', 'AWS_ENDPOINT_URL'),
      region: pick('AWS_REGION', 'S3_REGION') || 'us-east-1',
      bucket: pick('AWS_BUCKET', 'S3_BUCKET', 'AWS_S3_BUCKET'),
    },
    smtp: {
      host: pick('SMTP_HOST'), port: Number(pick('SMTP_PORT') || 587),
      user: pick('SMTP_USER'), pass: pick('SMTP_PASS'), from: pick('SMTP_FROM'),
    },
    isProd: process.env.NODE_ENV === 'production',
  };
}
