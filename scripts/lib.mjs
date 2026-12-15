import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../src/app.js';
import { startPaymentApp } from '../src/payment-service.js';
import { hashPassword } from '../src/auth/password.js';
import { createEvent } from '../src/services/events.js';

export const PASSWORD = 'User123!';

export function uniqueEmail(prefix = 'script') {
  return `${prefix}-${randomUUID().slice(0, 8)}@example.test`;
}

export function futureIso(days = 7) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Start an isolated app + mock payment gateway on ephemeral ports with a temporary
 * SQLite database. Used by the verification and load scripts so their evidence is
 * reproducible and never touches the development database.
 */
export async function startStack({ paymentOptions = {}, ...overrides } = {}) {
  const dbPath = path.join(os.tmpdir(), `ticketing-script-${randomUUID()}.sqlite`);
  const payment = await startPaymentApp(paymentOptions);
  const context = await createApp({
    dbPath,
    env: 'test',
    sessionSecret: 'script-session-secret',
    holdSeconds: 60,
    paymentUrl: `http://127.0.0.1:${payment.port}`,
    paymentTimeoutMs: 3000,
    paymentFaultMode: 'none',
    ...overrides,
    dbPath,
  });

  const server = context.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function createUser({
    email = uniqueEmail(),
    name = 'Script User',
    password = PASSWORD,
    role = 'user',
    tier = 'REGULAR',
  } = {}) {
    return context.models.User.create({
      name,
      email,
      passwordHash: await hashPassword(password),
      role,
      tier,
    });
  }

  async function createAdmin(email = uniqueEmail('admin')) {
    return createUser({ email, name: 'Script Admin', password: PASSWORD, role: 'admin' });
  }

  async function makeEvent({
    admin,
    title = 'Script Event',
    publish = true,
    startsAt = futureIso(),
    capacities = [4, 0, 0],
    prices = [10000, 5000, 2500],
  }) {
    return createEvent({
      models: context.models,
      actor: admin,
      publish,
      data: {
        title,
        description: 'Created by a verification script.',
        startsAt,
        capacityRing1: capacities[0],
        capacityRing2: capacities[1],
        capacityRing3: capacities[2],
        priceRing1: prices[0],
        priceRing2: prices[1],
        priceRing3: prices[2],
      },
    });
  }

  async function login(email, password = PASSWORD) {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (response.status !== 200) {
      throw new Error(`Login failed for ${email}: HTTP ${response.status}`);
    }
    const cookies = response.headers.getSetCookie?.() ?? [];
    const header = response.headers.get('set-cookie');
    const raw = cookies.length ? cookies : header ? [header] : [];
    if (!raw.length) throw new Error('No session cookie returned.');
    return raw.map((cookie) => cookie.split(';')[0]).join('; ');
  }

  async function api(cookie, route, { method = 'GET', body } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`${baseUrl}/api${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { status: response.status, data };
  }

  async function close() {
    await new Promise((resolve) => server.close(resolve));
    payment.server.close();
    await context.close();
    for (const suffix of ['', '-wal', '-shm']) {
      fs.rmSync(dbPath + suffix, { force: true });
    }
  }

  return { ...context, server, payment, baseUrl, dbPath, createUser, createAdmin, makeEvent, login, api, close };
}

export function writeEvidence(name, payload) {
  const dir = path.resolve('docs', 'evidence');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`);
  return file;
}

export function percentile(sorted, value) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((value / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}
