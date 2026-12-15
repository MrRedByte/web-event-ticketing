import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {
  ADMIN_PASSWORD,
  PASSWORD,
  createAdmin,
  createUser,
  loginAgent,
  makeEvent,
  startTestApp,
  uniqueEmail,
} from '../helpers.js';

let context;
let admin;
let member;
let memberAgent;

before(async () => {
  context = await startTestApp();
  admin = await createAdmin(context, {
    email: 'audit-admin@example.test',
    password: ADMIN_PASSWORD,
  });
  const email = uniqueEmail('audit-member');
  member = await createUser(context, { email });
  memberAgent = (await loginAgent(context, email, PASSWORD)).agent;
});

after(async () => {
  await context.close();
});

test('AUD: a reservation can be reconstructed across its full ticket lifecycle', async () => {
  const event = await makeEvent(context, {
    admin,
    title: 'AUD Lifecycle Event',
    capacities: [2, 0, 0],
  });

  const hold = await memberAgent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  const reservationId = hold.body.reservation.id;

  await memberAgent.post(`/api/reservations/${reservationId}/confirm`).expect(200);
  await memberAgent.post(`/api/reservations/${reservationId}/cancel`).expect(200);

  const adminAgent = (await loginAgent(context, admin.email, ADMIN_PASSWORD)).agent;
  const timeline = await adminAgent
    .get(`/api/admin/audit/timeline/${reservationId}`)
    .expect(200);

  assert.equal(timeline.body.reservation.id, reservationId);
  assert.equal(timeline.body.reservation.status, 'CANCELLED');
  assert.equal(timeline.body.reservation.user.email, member.email);
  assert.equal(timeline.body.tickets.length, 1);
  assert.equal(timeline.body.tickets[0].status, 'cancelled');
  assert.ok(timeline.body.reservation.paymentRef);

  const actions = timeline.body.events.map((entry) => entry.action);
  assert.deepEqual(actions, [
    'reservation.held',
    'payment.succeeded',
    'reservation.confirmed',
    'ticket.issued',
    'reservation.cancelled',
    'ticket.cancelled',
  ]);

  const orderedIds = timeline.body.events.map((entry) => entry.id);
  assert.deepEqual(orderedIds, [...orderedIds].sort((a, b) => a - b));
  const held = timeline.body.events[0];
  assert.equal(held.actor.id, member.id);
  assert.equal(held.actor.email, member.email);
  assert.equal(held.entityType, 'reservation');
  assert.equal(held.outcome, 'success');

  const serialized = JSON.stringify(timeline.body);
  assert.equal(serialized.includes('passwordHash'), false);
});

test('AUD: audit list supports filters and pagination', async () => {
  const adminAgent = (await loginAgent(context, admin.email, ADMIN_PASSWORD)).agent;
  const event = await makeEvent(context, {
    admin,
    title: 'AUD Filter Event',
    capacities: [2, 0, 0],
  });
  const hold = await memberAgent
    .post('/api/reservations')
    .send({ eventId: event.id, ring: 1, quantity: 1 })
    .expect(201);
  const reservationId = hold.body.reservation.id;

  const byReservation = await adminAgent
    .get(`/api/admin/audit?reservationId=${reservationId}`)
    .expect(200);
  assert.ok(byReservation.body.data.length >= 1);
  for (const entry of byReservation.body.data) {
    assert.equal(entry.reservationId, reservationId);
  }

  const byAction = await adminAgent
    .get('/api/admin/audit?action=reservation.held&pageSize=100')
    .expect(200);
  assert.ok(byAction.body.data.length >= 2);
  assert.ok(byAction.body.data.every((entry) => entry.action === 'reservation.held'));

  const byEntity = await adminAgent
    .get('/api/admin/audit?entityType=reservation&entityId=' + reservationId)
    .expect(200);
  assert.equal(byEntity.body.data.length, 1);

  const paged = await adminAgent
    .get('/api/admin/audit?pageSize=1&page=1&sort=id&order=desc')
    .expect(200);
  assert.equal(paged.body.data.length, 1);
  assert.equal(paged.body.pagination.pageSize, 1);
  assert.ok(paged.body.pagination.total > 1);

  const invalidOutcome = await adminAgent
    .get('/api/admin/audit?outcome=maybe')
    .expect(400);
  assert.equal(invalidOutcome.body.error.code, 'VALIDATION_ERROR');
});

test('AUD: failed logins are recorded with a failure outcome', async () => {
  const adminAgent = (await loginAgent(context, admin.email, ADMIN_PASSWORD)).agent;
  const email = uniqueEmail('failed-login');
  await createUser(context, { email });

  await request(context.app)
    .post('/api/auth/login')
    .send({ email, password: 'WrongPassword1!' })
    .expect(401);

  const failures = await adminAgent
    .get('/api/admin/audit?outcome=failure&action=auth.login_failed&pageSize=100')
    .expect(200);
  const match = failures.body.data.find((entry) => entry.details.email === email);
  assert.ok(match);
  assert.equal(match.actorId, null);
  assert.equal(match.actorRole, 'system');
});

test('AUD: ordinary users cannot read or mutate audit records', async () => {
  await memberAgent.get('/api/admin/audit').expect(403);
  await memberAgent.get('/api/admin/audit/timeline/1').expect(403);
  const anonymous = await request(context.app).get('/api/admin/audit').expect(401);
  assert.equal(anonymous.body.error.code, 'UNAUTHORIZED');

  const adminAgent = (await loginAgent(context, admin.email, ADMIN_PASSWORD)).agent;
  await adminAgent.patch('/api/admin/audit/1').expect(404);
  await adminAgent.delete('/api/admin/audit/1').expect(404);
});

test('AUD: database triggers make audit rows append-only', async () => {
  const log = await context.models.AuditLog.findOne({ order: [['id', 'ASC']] });
  assert.ok(log);

  async function assertTrigger(fn) {
    try {
      await fn();
      assert.fail('database trigger did not abort the modification');
    } catch (error) {
      const message = String(error?.original?.message ?? error?.message ?? '');
      assert.match(message, /append-only/);
    }
  }

  await assertTrigger(() =>
    context.models.AuditLog.update({ action: 'tampered' }, { where: { id: log.id } }),
  );
  await assertTrigger(() => context.models.AuditLog.destroy({ where: { id: log.id } }));

  const unchanged = await context.models.AuditLog.findByPk(log.id);
  assert.equal(unchanged.action, log.action);
});
