/**
 * Create a few realistic reservations on the running development server.
 * Requires `npm run seed` and `npm start` (defaults match the seeded accounts).
 */
const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const PASSWORD = process.env.SEED_PASSWORD || 'User123!';

async function request(path, { cookie, method = 'GET', body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let response;
  try {
    response = await fetch(`${BASE_URL}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    throw new Error(
      `Cannot reach ${BASE_URL} (${error.message}). Run "npm run seed" once, then "npm start" in another terminal.`,
    );
  }
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const message = data?.error?.message ?? `HTTP ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.code = data?.error?.code;
    throw error;
  }
  return data;
}

async function login(email, password = PASSWORD) {
  const response = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) {
    throw new Error(
      `Login failed for ${email} (HTTP ${response.status}). Run "npm run seed" to create the demo accounts.`,
    );
  }
  const cookies = response.headers.getSetCookie?.() ?? [];
  const header = response.headers.get('set-cookie');
  const raw = cookies.length ? cookies : header ? [header] : [];
  return raw.map((cookie) => cookie.split(';')[0]).join('; ');
}

const scenarios = [
  {
    email: 'regular@example.com',
    label: 'Regular member',
    ring: 2,
    quantity: 2,
    confirm: true,
  },
  {
    email: 'vip@example.com',
    label: 'VIP member',
    ring: 1,
    quantity: 3,
    confirm: true,
  },
  {
    email: 'reduced@example.com',
    label: 'Reduced member',
    ring: 3,
    quantity: 1,
    confirm: false,
  },
];

try {
  const events = await request('/events?when=upcoming&pageSize=2');
  if (!events.data.length) {
    throw new Error('No published upcoming events. Run "npm run seed" first.');
  }
  const event = events.data[0];
  console.log(`Using event #${event.id} — ${event.title}`);
  console.log(`Open the UI at ${BASE_URL}/#/events/${event.id}\n`);

  const created = [];
  for (const scenario of scenarios) {
    const cookie = await login(scenario.email);
    const hold = await request('/reservations', {
      cookie,
      method: 'POST',
      body: { eventId: event.id, ring: scenario.ring, quantity: scenario.quantity },
    });
    const reservation = hold.reservation;
    console.log(
      `${scenario.label.padEnd(16)} reservation #${reservation.id}  ` +
        `${scenario.quantity} × ring ${scenario.ring}  ${(reservation.totalPrice / 100).toFixed(2)} RON  HELD`,
    );

    if (scenario.confirm) {
      const confirmed = await request(`/reservations/${reservation.id}/confirm`, {
        cookie,
        method: 'POST',
      });
      const tickets = await request('/tickets', { cookie });
      console.log(
        `${''.padEnd(16)} -> confirmed with ${tickets.data.length} ticket(s) total; ` +
          `payment ${confirmed.reservation.paymentRef}`,
      );
    }
    created.push({ ...scenario, cookie, reservation });
  }

  const held = created.find((entry) => !entry.confirm);
  if (held) {
    console.log(
      `\nReservation #${held.reservation.id} is intentionally left as a live hold so you can watch the countdown, ` +
        `then the automatic expiry.`,
    );
  }
  console.log('\nAdmin audit trail:');
  console.log(`  ${BASE_URL}/#/admin/audit`);
  console.log('\nDemo reservation detail pages:');
  for (const entry of created) {
    console.log(`  #${entry.reservation.id}  ${BASE_URL}/#/reservations/${entry.reservation.id}`);
  }
} catch (error) {
  console.error(`demo-reservations failed: ${error.message}`);
  process.exitCode = 1;
}
