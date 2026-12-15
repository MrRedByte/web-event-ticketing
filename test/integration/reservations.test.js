import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_PASSWORD,
  PASSWORD,
  createAdmin,
  createUser,
  loginAgent,
  makeEvent,
  sleep,
  startTestApp,
  uniqueEmail,
} from '../helpers.js';

let context;
let admin;
let eventCounter = 0;

before(async () => {
  context = await startTestApp();
  admin = await createAdmin(context, {
    email: 'reservations-admin@example.test',
    password: ADMIN_PASSWORD,
  });
});

after(async () => {
  await context.close();
});

async function newEvent(capacities = [4, 0, 0], prices = [10000, 5000, 2500]) {
  eventCounter += 1;
  return makeEvent(context, {
    admin,
    title: `Reservation Event ${eventCounter}`,
    capacities,
    prices,
  });
}

async function regularAgent(tier = 'REGULAR') {
  const email = uniqueEmail('member');
  const user = await createUser(context, { email, tier });
  const { agent } = await loginAgent(context, email, PASSWORD);
  return { agent, user, email };
}

test('a member can hold seats and availability decreases atomically', async () => {
  const event = await newEvent([2, 0, 0]);
  const { agent } = await regularAgent('REGULAR');

  const response = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 2 })
    .expect(201);

  const reservation = response.body.reservation;
  assert.equal(reservation.status, 'HELD');
  assert.equal(reservation.quantity, 2);
  assert.equal(reservation.unitPrice, 10000);
  assert.equal(reservation.totalPrice, 20000);
  assert.equal(reservation.seats.length, 2);
  assert.match(reservation.seats[0].label, /^R1-/);

  const detail = await agent.get(`/api/events/${event.id}`).expect(200);
  assert.equal(detail.body.event.rings[0].available, 0);

  const conflict = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(409);
  assert.equal(conflict.body.error.code, 'INSUFFICIENT_CAPACITY');
});

test('hold requests validate ring, quantity, and membership limits', async () => {
  const event = await newEvent([10, 0, 0]);
  const { agent } = await regularAgent('REGULAR');

  await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 4, quantity: 1 })
    .expect(400);
  await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 0 })
    .expect(400);
  await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1.5 })
    .expect(400);
  await agent
    .post('/api/reservations')
    .send({ eventId: 999999, ring: 1, quantity: 1 })
    .expect(404);

  const regularLimit = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 5 })
    .expect(409);
  assert.equal(regularLimit.body.error.code, 'TIER_LIMIT');

  const vipEvent = await newEvent([10, 0, 0]);
  const { agent: vipAgent } = await regularAgent('VIP');
  const vipHold = await vipAgent
    .post('/api/reservations')
    .send({ eventId: vipEvent.id, ring: 1, quantity: 2 })
    .expect(201);
  assert.equal(vipHold.body.reservation.unitPrice, 15000);
  assert.equal(vipHold.body.reservation.totalPrice, 30000);

  const { agent: reducedAgent } = await regularAgent('REDUCED');
  const reducedLimit = await reducedAgent
    .post('/api/reservations')
    .send({ eventId: vipEvent.id, ring: 1, quantity: 3 })
    .expect(409);
  assert.equal(reducedLimit.body.error.code, 'TIER_LIMIT');
});

test('confirmation charges the mock gateway, issues tickets, and is idempotent', async () => {
  const event = await newEvent([2, 0, 0]);
  const { agent } = await regularAgent('REGULAR');

  const hold = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  const reservationId = hold.body.reservation.id;

  const confirmed = await agent
    .post(`/api/reservations/${reservationId}/confirm`)
    .expect(200);
  assert.equal(confirmed.body.reservation.status, 'CONFIRMED');
  assert.match(confirmed.body.reservation.paymentRef, /^ch_/);
  assert.ok(confirmed.body.reservation.confirmedAt);

  const tickets = await agent.get('/api/tickets').expect(200);
  assert.equal(tickets.body.data.length, 1);
  assert.equal(tickets.body.data[0].status, 'valid');
  assert.equal(tickets.body.data[0].reservationId, reservationId);
  assert.match(tickets.body.data[0].code, /^TKT-[0-9A-F]{12}$/);

  const replay = await agent
    .post(`/api/reservations/${reservationId}/confirm`)
    .expect(200);
  assert.equal(replay.body.reservation.status, 'CONFIRMED');
  assert.equal(await context.models.Ticket.count({ where: { reservationId } }), 1);

  const logs = await context.models.AuditLog.findAll({
    where: { reservationId },
    order: [['id', 'ASC']],
  });
  const actions = logs.map((log) => log.action);
  assert.ok(actions.includes('payment.succeeded'));
  assert.ok(actions.includes('reservation.confirmed'));
  assert.ok(actions.includes('ticket.issued'));
});

test('reservation ownership is enforced with 404 responses', async () => {
  const event = await newEvent([2, 0, 0]);
  const { agent: owner } = await regularAgent('REGULAR');
  const { agent: other } = await regularAgent('REGULAR');

  const hold = await owner
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  const id = hold.body.reservation.id;

  await other.get(`/api/reservations/${id}`).expect(404);
  await other.post(`/api/reservations/${id}/confirm`).expect(404);
  await other.post(`/api/reservations/${id}/cancel`).expect(404);

  const anonymous = await fetch(`${context.baseUrl}/api/reservations`);
  assert.equal(anonymous.status, 401);
});

test('cancelling a hold releases its seats for another member', async () => {
  const event = await newEvent([1, 0, 0]);
  const { agent: first } = await regularAgent('REGULAR');
  const { agent: second } = await regularAgent('REGULAR');

  const hold = await first
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  const id = hold.body.reservation.id;

  await second
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(409);

  const cancelled = await first.post(`/api/reservations/${id}/cancel`).expect(200);
  assert.equal(cancelled.body.reservation.status, 'CANCELLED');
  assert.equal(cancelled.body.reservation.seats.length, 0);

  const rebook = await second
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  assert.equal(rebook.body.reservation.status, 'HELD');
});

test('cancelling a confirmed reservation cancels tickets and frees seats', async () => {
  const event = await newEvent([1, 0, 0]);
  const { agent } = await regularAgent('REGULAR');
  const hold = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  const id = hold.body.reservation.id;
  await agent.post(`/api/reservations/${id}/confirm`).expect(200);

  const cancelled = await agent.post(`/api/reservations/${id}/cancel`).expect(200);
  assert.equal(cancelled.body.reservation.status, 'CANCELLED');

  const tickets = await agent.get('/api/tickets').expect(200);
  assert.equal(tickets.body.data[0].status, 'cancelled');

  const adminAgent = await loginAgent(context, admin.email, ADMIN_PASSWORD);
  const timeline = await adminAgent.agent
    .get(`/api/admin/audit/timeline/${id}`)
    .expect(200);
  const actions = timeline.body.events.map((entry) => entry.action);
  assert.ok(actions.includes('reservation.cancelled'));
  assert.ok(actions.includes('ticket.cancelled'));
});

test('an expired hold cannot be confirmed and its seats are released', async () => {
  const event = await newEvent([1, 0, 0]);
  const { agent } = await regularAgent('REGULAR');
  const hold = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  const id = hold.body.reservation.id;

  await context.models.Reservation.update(
    { holdExpiresAt: new Date(Date.now() - 1000) },
    { where: { id } },
  );

  const expired = await agent.post(`/api/reservations/${id}/confirm`).expect(409);
  assert.equal(expired.body.error.code, 'HOLD_EXPIRED');

  const row = await context.models.Reservation.findByPk(id);
  assert.equal(row.status, 'EXPIRED');
  assert.equal(
    await context.models.ReservationSeat.count({ where: { reservationId: id, activeSlot: 1 } }),
    0,
  );

  const rebook = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  assert.equal(rebook.body.reservation.status, 'HELD');
});

test('cancelling or re-confirming an expired reservation is rejected', async () => {
  const event = await newEvent([1, 0, 0]);
  const { agent } = await regularAgent('REGULAR');
  const hold = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  const id = hold.body.reservation.id;

  await context.models.Reservation.update(
    { holdExpiresAt: new Date(Date.now() - 1000) },
    { where: { id } },
  );
  await agent.post(`/api/reservations/${id}/confirm`).expect(409);
  const again = await agent.post(`/api/reservations/${id}/cancel`).expect(409);
  assert.equal(again.body.error.code, 'INVALID_STATE');
});

test('a declined payment leaves the hold intact and records a failure', async () => {
  const declinedContext = await startTestApp({ paymentFaultMode: 'decline' });
  try {
    const declinedAdmin = await createAdmin(declinedContext, {
      email: 'declined-admin@example.test',
      password: ADMIN_PASSWORD,
    });
    const event = await makeEvent(declinedContext, {
      admin: declinedAdmin,
      capacities: [1, 0, 0],
    });
    const email = uniqueEmail('declined');
    await createUser(declinedContext, { email });
    const { agent } = await loginAgent(declinedContext, email, PASSWORD);

    const hold = await agent
      .post('/api/reservations')
      .send({ eventId: event.id, ring: 1, quantity: 1 })
      .expect(201);
    const id = hold.body.reservation.id;

    const declined = await agent.post(`/api/reservations/${id}/confirm`).expect(402);
    assert.equal(declined.body.error.code, 'CARD_DECLINED');
    assert.match(declined.body.error.message, /declined/i);

    const row = await declinedContext.models.Reservation.findByPk(id);
    assert.equal(row.status, 'HELD');

    const logs = await declinedContext.models.AuditLog.findAll({
      where: { reservationId: id, action: 'payment.failed' },
    });
    assert.equal(logs.length, 1);
    assert.equal(logs[0].outcome, 'failure');
  } finally {
    await declinedContext.close();
  }
});

test('a payment timeout returns 502 and does not confirm the hold', async () => {
  const slowContext = await startTestApp({
    paymentFaultMode: 'timeout',
    paymentTimeoutMs: 120,
    paymentOptions: { timeoutDelayMs: 500 },
  });
  try {
    const slowAdmin = await createAdmin(slowContext, {
      email: 'slow-admin@example.test',
      password: ADMIN_PASSWORD,
    });
    const event = await makeEvent(slowContext, { admin: slowAdmin, capacities: [1, 0, 0] });
    const email = uniqueEmail('slow');
    await createUser(slowContext, { email });
    const { agent } = await loginAgent(slowContext, email, PASSWORD);
    const hold = await agent
      .post('/api/reservations')
      .send({ eventId: event.id, ring: 1, quantity: 1 })
      .expect(201);
    const id = hold.body.reservation.id;

    const timeout = await agent.post(`/api/reservations/${id}/confirm`).expect(502);
    assert.equal(timeout.body.error.code, 'PAYMENT_TIMEOUT');
    const row = await slowContext.models.Reservation.findByPk(id);
    assert.equal(row.status, 'HELD');
  } finally {
    await slowContext.close();
  }
});

test('reservation list filters by status', async () => {
  const event = await newEvent([3, 0, 0]);
  const { agent } = await regularAgent('REGULAR');
  const held = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  const confirmed = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  await agent.post(`/api/reservations/${confirmed.body.reservation.id}/confirm`).expect(200);

  const heldList = await agent.get('/api/reservations?status=HELD').expect(200);
  assert.equal(heldList.body.data.length, 1);
  assert.equal(heldList.body.data[0].id, held.body.reservation.id);

  const confirmedList = await agent.get('/api/reservations?status=CONFIRMED').expect(200);
  assert.equal(confirmedList.body.data.length, 1);

  const badStatus = await agent.get('/api/reservations?status=WHATEVER').expect(400);
  assert.equal(badStatus.body.error.code, 'VALIDATION_ERROR');
});

test('a past event cannot be booked', async () => {
  const pastEvent = await makeEvent(context, {
    admin,
    title: 'Past Booking Event',
    startsAt: new Date(Date.now() - 1000).toISOString(),
    capacities: [1, 0, 0],
  });
  const { agent } = await regularAgent('REGULAR');
  const response = await agent
    .post('/api/reservations')
    .send({ eventId: pastEvent.id, ring: 1, quantity: 1 })
    .expect(409);
  assert.equal(response.body.error.code, 'EVENT_STARTED');
});

test('the expiry sweeper releases stale holds', async () => {
  const event = await newEvent([1, 0, 0]);
  const { agent } = await regularAgent('REGULAR');
  const hold = await agent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  const id = hold.body.reservation.id;
  await context.models.Reservation.update(
    { holdExpiresAt: new Date(Date.now() - 1000) },
    { where: { id } },
  );

  const { expireDueReservations } = await import('../../src/services/reservations.js');
  const expired = await expireDueReservations({ models: context.models });
  assert.ok(expired >= 1);

  const row = await context.models.Reservation.findByPk(id);
  assert.equal(row.status, 'EXPIRED');
  await sleep(5);
});
