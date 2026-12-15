import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function num(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Load runtime configuration. Tests pass overrides; everything else comes from env.
 */
export function loadConfig(overrides = {}) {
  const env = process.env;
  const config = {
    root: ROOT_DIR,
    env: env.NODE_ENV || 'development',
    port: num(env.PORT, 3000),
    dbPath: env.DB_PATH || path.join(ROOT_DIR, 'data', 'ticketing.sqlite'),
    sessionSecret: env.SESSION_SECRET || 'dev-only-insecure-session-secret',
    holdSeconds: num(env.HOLD_SECONDS, 600),
    sweepIntervalMs: num(env.SWEEP_INTERVAL_MS, 5000),
    paymentUrl: env.PAYMENT_URL || 'http://127.0.0.1:4000',
    paymentPort: num(env.PAYMENT_PORT, 4000),
    paymentTimeoutMs: num(env.PAYMENT_TIMEOUT_MS, 2000),
    paymentFaultMode: env.PAYMENT_FAULT_MODE || 'none',
    startMockPayment: env.START_MOCK_PAYMENT !== '0',
    adminEmail: env.ADMIN_EMAIL || 'admin@example.com',
    adminPassword: env.ADMIN_PASSWORD || 'Admin123!',
    seedPassword: env.SEED_PASSWORD || 'User123!',
    trustProxy: env.TRUST_PROXY === '1',
    sessionMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
  };
  return { ...config, ...overrides };
}

export const STADIUM = {
  name: 'National Stadium',
  rings: {
    1: { name: 'Lower Ring', capacity: 20000, sectionSize: 200 },
    2: { name: 'Middle Ring', capacity: 6000, sectionSize: 120 },
    3: { name: 'Upper Ring', capacity: 20000, sectionSize: 200 },
  },
};
