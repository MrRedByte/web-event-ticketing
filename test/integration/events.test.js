import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {
  ADMIN_PASSWORD,
  createAdmin,
  createUser,
  loginAgent,
  makeEvent,
  startTestApp,
  uniqueEmail,
  futureIso,
} from '../helpers.js';

let context;
let admin;

before(async () => {
  context = await startTestApp();
  admin = await createAdmin(context, { email: 'events-admin@example.test', password: ADMIN_PASSWORD });
});

after(async () => {
  await context.close();
});

function eventPayload(overrides = {}) {
  return {
    title: 'Explorer Test Event',
    description: 'Testing event creation.',
    startsAt: futureIso(10),
    priceRing1: 12000,
    priceRing2: 7000,
    priceRing3: 3000,
    capacityRing1: 2,
    capacityRing2: 1,
    capacityRing3: 0,
    publish: true,
    ...overrides,
  };
}

test('admin creates a published event and numbered seats are materialized', async () => {
  const { agent } = await loginAgent(context, admin.email, ADMIN_PASSWORD);
  const response = await agent
    .post('/api/admin/events')
    .send(eventPayload())
    .expect(201);

  const event = response.body.event;
  assert.equal(event.title, 'Explorer Test Event');
  assert.equal(event.status, 'published');
  assert.equal(event.rings.length, 3);
  assert.equal(event.rings[0].available, 2);
  assert.equal(event.rings[1].available, 1);
  assert.equal(event.rings[2].available, 0);

  const seatCount = await context.models.Seat.count({ where: { eventId: event.id } });
  assert.equal(seatCount, 3);
  const seats = await context.models.Seat.findAll({
    where: { eventId: event.id },
    order: [['ring', 'ASC'], ['number', 'ASC']],
  });
  assert.deepEqual(
    seats.map((seat) => seat.ring),
    [1, 1, 2],
  );
  assert.match(seats[0].label, /^R1-S001-001$/);

  const publicList = await request(context.app).get('/api/events').expect(200);
  assert.ok(publicList.body.data.some((item) => item.id === event.id));
});

test('draft events are hidden from members but visible to admins', async () => {
  const { agent } = await loginAgent(context, admin.email, ADMIN_PASSWORD);
  const response = await agent
    .post('/api/admin/events')
    .send(eventPayload({ title: 'Hidden Draft', publish: false }))
    .expect(201);
  const draftId = response.body.event.id;

  await request(context.app).get(`/api/events/${draftId}`).expect(404);
  const publicList = await request(context.app).get('/api/events?when=all').expect(200);
  assert.equal(publicList.body.data.some((item) => item.id === draftId), false);

  const adminDetail = await agent.get(`/api/events/${draftId}`).expect(200);
  assert.equal(adminDetail.body.event.status, 'draft');

  const adminList = await agent.get('/api/admin/events?status=draft').expect(200);
  assert.ok(adminList.body.data.some((item) => item.id === draftId));
});

test('event validation rejects bad dates, capacities, prices, and zero-capacity events', async () => {
  const { agent } = await loginAgent(context, admin.email, ADMIN_PASSWORD);

  const past = await agent
    .post('/api/admin/events')
    .send(eventPayload({ startsAt: new Date(Date.now() - 86400000).toISOString() }))
    .expect(400);
  assert.equal(past.body.error.code, 'VALIDATION_ERROR');

  const empty = await agent
    .post('/api/admin/events')
    .send(eventPayload({ capacityRing1: 0, capacityRing2: 0, capacityRing3: 0 }))
    .expect(400);
  assert.match(empty.body.error.message, /capacity/);

  const tooLarge = await agent
    .post('/api/admin/events')
    .send(eventPayload({ capacityRing2: 6001 }))
    .expect(400);
  assert.match(tooLarge.body.error.message, /capacityRing2/);

  const negativePrice = await agent
    .post('/api/admin/events')
    .send(eventPayload({ priceRing1: -1 }))
    .expect(400);
  assert.match(negativePrice.body.error.message, /priceRing1/);

  const badTitle = await agent
    .post('/api/admin/events')
    .send(eventPayload({ title: 'x' }))
    .expect(400);
  assert.match(badTitle.body.error.message, /title/);

  const invalidDate = await agent
    .post('/api/admin/events')
    .send(eventPayload({ startsAt: 'tomorrow' }))
    .expect(400);
  assert.equal(invalidDate.body.error.code, 'VALIDATION_ERROR');
});

test('tier pricing is reflected in public event details', async () => {
  const { agent: adminAgent } = await loginAgent(context, admin.email, ADMIN_PASSWORD);
  const response = await adminAgent
    .post('/api/admin/events')
    .send(eventPayload({ title: 'Tier Price Event', capacityRing1: 1, capacityRing2: 0, capacityRing3: 0 }))
    .expect(201);
  const eventId = response.body.event.id;

  const vipEmail = uniqueEmail('vip');
  await createUser(context, { email: vipEmail, tier: 'VIP' });
  const { agent: vipAgent } = await loginAgent(context, vipEmail);
  const vipView = await vipAgent.get(`/api/events/${eventId}`).expect(200);
  assert.equal(vipView.body.event.rings[0].basePrice, 12000);
  assert.equal(vipView.body.event.rings[0].tierPrice, 18000);

  const reducedEmail = uniqueEmail('reduced');
  await createUser(context, { email: reducedEmail, tier: 'REDUCED' });
  const { agent: reducedAgent } = await loginAgent(context, reducedEmail);
  const reducedView = await reducedAgent.get(`/api/events/${eventId}`).expect(200);
  assert.equal(reducedView.body.event.rings[0].tierPrice, 6000);
});

test('event listing supports search, sorting, and pagination', async () => {
  await makeEvent(context, {
    admin,
    title: 'Alpha Pagination One',
    startsAt: futureIso(3),
    capacities: [1, 0, 0],
  });
  await makeEvent(context, {
    admin,
    title: 'Alpha Pagination Two',
    startsAt: futureIso(5),
    capacities: [1, 0, 0],
  });
  await makeEvent(context, {
    admin,
    title: 'Beta Pagination Three',
    startsAt: futureIso(4),
    capacities: [1, 0, 0],
  });

  const firstPage = await request(context.app)
    .get('/api/events?search=Alpha&sort=title&order=asc&page=1&pageSize=1')
    .expect(200);
  assert.equal(firstPage.body.pagination.total, 2);
  assert.equal(firstPage.body.pagination.totalPages, 2);
  assert.equal(firstPage.body.data.length, 1);
  assert.equal(firstPage.body.data[0].title, 'Alpha Pagination One');

  const secondPage = await request(context.app)
    .get('/api/events?search=Alpha&sort=title&order=asc&page=2&pageSize=1')
    .expect(200);
  assert.equal(secondPage.body.data[0].title, 'Alpha Pagination Two');

  const badSort = await request(context.app).get('/api/events?sort=description').expect(400);
  assert.equal(badSort.body.error.code, 'VALIDATION_ERROR');

  const badPage = await request(context.app).get('/api/events?page=0').expect(400);
  assert.equal(badPage.body.error.code, 'VALIDATION_ERROR');
});

test('event status transitions are enforced', async () => {
  const { agent } = await loginAgent(context, admin.email, ADMIN_PASSWORD);
  const created = await agent
    .post('/api/admin/events')
    .send(eventPayload({ title: 'Transition Event', publish: false }))
    .expect(201);
  const id = created.body.event.id;

  const published = await agent
    .patch(`/api/admin/events/${id}/status`)
    .send({ status: 'published' })
    .expect(200);
  assert.equal(published.body.event.status, 'published');

  const twice = await agent
    .patch(`/api/admin/events/${id}/status`)
    .send({ status: 'published' })
    .expect(409);
  assert.equal(twice.body.error.code, 'INVALID_EVENT_STATE');

  const cancelled = await agent
    .patch(`/api/admin/events/${id}/status`)
    .send({ status: 'cancelled' })
    .expect(200);
  assert.equal(cancelled.body.event.status, 'cancelled');

  const cancelAgain = await agent
    .patch(`/api/admin/events/${id}/status`)
    .send({ status: 'cancelled' })
    .expect(409);
  assert.equal(cancelAgain.body.error.code, 'INVALID_EVENT_STATE');

  await request(context.app).get(`/api/events/${id}`).expect(404);
});
