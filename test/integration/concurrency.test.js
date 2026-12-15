import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_PASSWORD,
  PASSWORD,
  apiFetch,
  createAdmin,
  createUser,
  loginCookie,
  makeEvent,
  sleep,
  startTestApp,
  uniqueEmail,
} from '../helpers.js';

let context;
let admin;

before(async () => {
  context = await startTestApp();
  admin = await createAdmin(context, {
    email: 'concurrency-admin@example.test',
    password: ADMIN_PASSWORD,
  });
});

after(async () => {
  await context.close();
});

test('CON: 20 concurrent holds against one seat produce exactly one allocation', async () => {
  const event = await makeEvent(context, {
    admin,
    title: 'CON One Seat',
    capacities: [1, 0, 0],
    prices: [5000, 0, 0],
  });

  const cookies = [];
  for (let index = 0; index < 20; index += 1) {
    const email = uniqueEmail(`competing-${index}`);
    await createUser(context, { email });
    cookies.push(await loginCookie(context, email, PASSWORD));
  }

  const results = await Promise.all(
    cookies.map((cookie) =>
      apiFetch(context, cookie, '/reservations', {
        method: 'POST',
        body: { eventId: event.id, ring: 1, quantity: 1 },
      }),
    ),
  );

  const successes = results.filter((result) => result.status === 201);
  const conflicts = results.filter((result) => result.status === 409);
  assert.equal(successes.length, 1, 'exactly one request may win the last seat');
  assert.equal(conflicts.length, 19, 'the other 19 requests must be rejected');
  for (const conflict of conflicts) {
    assert.equal(conflict.data.error.code, 'INSUFFICIENT_CAPACITY');
  }

  const activeAllocations = await context.models.ReservationSeat.findAll({
    where: { eventId: event.id, activeSlot: 1 },
  });
  assert.equal(activeAllocations.length, 1);
  assert.equal(new Set(activeAllocations.map((row) => row.seatId)).size, 1);

  const held = await context.models.Reservation.count({
    where: { eventId: event.id, status: 'HELD' },
  });
  assert.equal(held, 1);
  assert.equal(await context.models.Ticket.count({ where: { eventId: event.id } }), 0);
});

test('CON: simultaneous confirmations create one ticket set without duplicates', async () => {
  const event = await makeEvent(context, {
    admin,
    title: 'CON Simultaneous Confirm',
    capacities: [4, 0, 0],
  });
  const email = uniqueEmail('confirm-race');
  await createUser(context, { email });
  const cookie = await loginCookie(context, email, PASSWORD);

  const hold = await apiFetch(context, cookie, '/reservations', {
    method: 'POST',
    body: { eventId: event.id, ring: 1, quantity: 2 },
  });
  assert.equal(hold.status, 201);
  const reservationId = hold.data.reservation.id;

  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      apiFetch(context, cookie, `/reservations/${reservationId}/confirm`, {
        method: 'POST',
      }),
    ),
  );

  assert.equal(results.filter((result) => result.status === 200).length, 20);
  assert.equal(await context.models.Ticket.count({ where: { reservationId } }), 2);
  assert.equal(
    await context.models.ReservationSeat.count({
      where: { reservationId, activeSlot: 1 },
    }),
    2,
  );
  const row = await context.models.Reservation.findByPk(reservationId);
  assert.equal(row.status, 'CONFIRMED');
});

test('CON: expiration wins against a slow confirmation, refunds, and releases seats', async () => {
  const slowContext = await startTestApp({
    holdSeconds: 1,
    paymentTimeoutMs: 3000,
    paymentOptions: { chargeDelayMs: 1200 },
  });
  try {
    const slowAdmin = await createAdmin(slowContext, {
      email: 'expiry-admin@example.test',
      password: ADMIN_PASSWORD,
    });
    const event = await makeEvent(slowContext, {
      admin: slowAdmin,
      title: 'CON Expiry Race',
      capacities: [1, 0, 0],
    });
    const email = uniqueEmail('expiry-race');
    await createUser(slowContext, { email });
    const cookie = await loginCookie(slowContext, email, PASSWORD);

    const hold = await apiFetch(slowContext, cookie, '/reservations', {
      method: 'POST',
      body: { eventId: event.id, ring: 1, quantity: 1 },
    });
    assert.equal(hold.status, 201);
    const reservationId = hold.data.reservation.id;

    await sleep(100);
    const confirmation = await apiFetch(
      slowContext,
      cookie,
      `/reservations/${reservationId}/confirm`,
      { method: 'POST' },
    );
    assert.equal(confirmation.status, 409);
    assert.equal(confirmation.data.error.code, 'HOLD_EXPIRED');

    const row = await slowContext.models.Reservation.findByPk(reservationId);
    assert.equal(row.status, 'EXPIRED');
    assert.equal(await slowContext.models.Ticket.count({ where: { reservationId } }), 0);
    assert.equal(
      await slowContext.models.ReservationSeat.count({
        where: { reservationId, activeSlot: 1 },
      }),
      0,
    );

    const actions = (
      await slowContext.models.AuditLog.findAll({
        where: { reservationId },
        order: [['id', 'ASC']],
      })
    ).map((log) => log.action);
    assert.ok(actions.includes('reservation.expired'));
    assert.ok(actions.includes('payment.succeeded'));
    assert.ok(actions.includes('payment.refunded'));

    const rebook = await apiFetch(slowContext, cookie, '/reservations', {
      method: 'POST',
      body: { eventId: event.id, ring: 1, quantity: 1 },
    });
    assert.equal(rebook.status, 201);
  } finally {
    await slowContext.close();
  }
});

test('CON: repeated cancellation is rejected and cannot double-release', async () => {
  const event = await makeEvent(context, {
    admin,
    title: 'CON Repeat Cancel',
    capacities: [1, 0, 0],
  });
  const email = uniqueEmail('repeat-cancel');
  await createUser(context, { email });
  const cookie = await loginCookie(context, email, PASSWORD);

  const hold = await apiFetch(context, cookie, '/reservations', {
    method: 'POST',
    body: { eventId: event.id, ring: 1, quantity: 1 },
  });
  const reservationId = hold.data.reservation.id;

  const first = await apiFetch(context, cookie, `/reservations/${reservationId}/cancel`, {
    method: 'POST',
  });
  assert.equal(first.status, 200);

  const second = await apiFetch(context, cookie, `/reservations/${reservationId}/cancel`, {
    method: 'POST',
  });
  assert.equal(second.status, 409);
  assert.equal(second.data.error.code, 'INVALID_STATE');
});
