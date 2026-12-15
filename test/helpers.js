import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { startPaymentApp } from '../src/payment-service.js';
import { hashPassword } from '../src/auth/password.js';
import { createEvent } from '../src/services/events.js';

export const PASSWORD = 'User123!';
export const ADMIN_PASSWORD = 'Admin123!';
export const futureIso = (days = 7) =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

export function uniqueEmail(prefix = 'user') {
  return `${prefix}-${randomUUID().slice(0, 8)}@example.test`;
}

export async function startTestApp(overrides = {}) {
  const dbPath = path.join(os.tmpdir(), `ticketing-test-${randomUUID()}.sqlite`);
  const payment = await startPaymentApp(overrides.paymentOptions ?? {});
  const context = await createApp({
    dbPath,
    env: 'test',
    sessionSecret: 'test-session-secret',
    holdSeconds: 60,
    sweepIntervalMs: 1000,
    paymentUrl: `http://127.0.0.1:${payment.port}`,
    paymentTimeoutMs: 3000,
    paymentFaultMode: 'none',
    ...overrides,
    dbPath,
  });

  const server = context.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function close() {
    await new Promise((resolve) => server.close(resolve));
    payment.server.close();
    await context.close();
    for (const suffix of ['', '-wal', '-shm']) {
      fs.rmSync(dbPath + suffix, { force: true });
    }
  }

  return { ...context, server, payment, baseUrl, dbPath, close };
}

export async function createUser(
  context,
  {
    email = uniqueEmail(),
    name = 'Test User',
    password = PASSWORD,
    role = 'user',
    tier = 'REGULAR',
  } = {},
) {
  return context.models.User.create({
    name,
    email,
    passwordHash: await hashPassword(password),
    role,
    tier,
  });
}

export async function createAdmin(context, overrides = {}) {
  return createUser(context, {
    email: overrides.email ?? uniqueEmail('admin'),
    name: 'Test Admin',
    password: overrides.password ?? ADMIN_PASSWORD,
    role: 'admin',
    ...overrides,
  });
}

export async function makeEvent(
  context,
  {
    admin,
    title = 'Test Event',
    publish = true,
    startsAt = futureIso(),
    capacities = [4, 2, 2],
    prices = [10000, 5000, 2500],
  } = {},
) {
  return createEvent({
    models: context.models,
    actor: admin,
    publish,
    data: {
      title,
      description: 'A test event.',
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

export async function loginAgent(context, email, password = PASSWORD) {
  const agent = request.agent(context.app);
  const response = await agent
    .post('/api/auth/login')
    .send({ email, password })
    .expect(200);
  return { agent, user: response.body.user };
}

export async function loginCookie(context, email, password = PASSWORD) {
  const response = await fetch(`${context.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (response.status !== 200) {
    throw new Error(`Login failed for ${email}: ${response.status}`);
  }
  const rawCookies = response.headers.getSetCookie?.() ?? [];
  const header = response.headers.get('set-cookie');
  const cookies = rawCookies.length ? rawCookies : header ? [header] : [];
  if (!cookies.length) throw new Error('No session cookie returned.');
  return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
}

export async function apiFetch(context, cookie, path, { method = 'GET', body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${context.baseUrl}/api${path}`, {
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

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
