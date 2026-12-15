import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {
  ADMIN_PASSWORD,
  PASSWORD,
  createAdmin,
  createUser,
  startTestApp,
  uniqueEmail,
} from '../helpers.js';

let context;
let admin;

before(async () => {
  context = await startTestApp();
  admin = await createAdmin(context, { email: 'admin@example.test', password: ADMIN_PASSWORD });
});

after(async () => {
  await context.close();
});

test('registration creates a standard user, sets an HttpOnly session cookie, and hides the hash', async () => {
  const email = uniqueEmail('register');
  const agent = request.agent(context.app);
  const response = await agent
    .post('/api/auth/register')
    .send({ name: 'New Member', email, password: 'Password123!', tier: 'VIP' })
    .expect(201);

  assert.equal(response.body.user.email, email);
  assert.equal(response.body.user.role, 'user');
  assert.equal(response.body.user.tier, 'VIP');
  assert.equal(response.body.user.passwordHash, undefined);

  const cookie = response.headers['set-cookie']?.join(';') ?? '';
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);

  const me = await agent.get('/api/auth/me').expect(200);
  assert.equal(me.body.user.email, email);
});

test('registration validates inputs and rejects duplicate emails', async () => {
  const email = uniqueEmail('duplicate');
  await request(context.app)
    .post('/api/auth/register')
    .send({ name: 'First', email, password: PASSWORD, tier: 'REGULAR' })
    .expect(201);

  const duplicate = await request(context.app)
    .post('/api/auth/register')
    .send({ name: 'Second', email, password: PASSWORD, tier: 'REGULAR' })
    .expect(409);
  assert.equal(duplicate.body.error.code, 'EMAIL_TAKEN');

  const shortPassword = await request(context.app)
    .post('/api/auth/register')
    .send({ name: 'Short', email: uniqueEmail(), password: 'short', tier: 'REGULAR' })
    .expect(400);
  assert.equal(shortPassword.body.error.code, 'VALIDATION_ERROR');

  const badEmail = await request(context.app)
    .post('/api/auth/register')
    .send({ name: 'Bad', email: 'not-an-email', password: PASSWORD, tier: 'REGULAR' })
    .expect(400);
  assert.equal(badEmail.body.error.code, 'VALIDATION_ERROR');

  const badTier = await request(context.app)
    .post('/api/auth/register')
    .send({ name: 'Bad', email: uniqueEmail(), password: PASSWORD, tier: 'GOLD' })
    .expect(400);
  assert.equal(badTier.body.error.code, 'VALIDATION_ERROR');

  const empty = await request(context.app).post('/api/auth/register').send({}).expect(400);
  assert.equal(empty.body.error.code, 'VALIDATION_ERROR');
});

test('login succeeds with the right password and fails generically otherwise', async () => {
  const email = uniqueEmail('login');
  const user = await createUser(context, { email, tier: 'REDUCED' });

  const agent = request.agent(context.app);
  const response = await agent
    .post('/api/auth/login')
    .send({ email, password: PASSWORD })
    .expect(200);
  assert.equal(response.body.user.id, user.id);
  assert.equal(response.body.user.tier, 'REDUCED');

  const wrong = await request(context.app)
    .post('/api/auth/login')
    .send({ email, password: 'WrongPassword1!' })
    .expect(401);
  assert.equal(wrong.body.error.code, 'UNAUTHORIZED');
  assert.equal(wrong.body.error.message, 'Email or password is incorrect.');

  const unknown = await request(context.app)
    .post('/api/auth/login')
    .send({ email: uniqueEmail('nobody'), password: PASSWORD })
    .expect(401);
  assert.equal(unknown.body.error.message, 'Email or password is incorrect.');
});

test('logout clears the session', async () => {
  const email = uniqueEmail('logout');
  await createUser(context, { email });
  const agent = request.agent(context.app);
  await agent.post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);

  await agent.post('/api/auth/logout').expect(204);
  const me = await agent.get('/api/auth/me').expect(200);
  assert.equal(me.body.user, null);
});

test('ordinary users cannot access admin endpoints', async () => {
  const email = uniqueEmail('ordinary');
  await createUser(context, { email });
  const agent = request.agent(context.app);
  await agent.post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);

  const forbidden = await agent.get('/api/admin/audit').expect(403);
  assert.equal(forbidden.body.error.code, 'FORBIDDEN');

  const guest = await request(context.app).get('/api/admin/audit').expect(401);
  assert.equal(guest.body.error.code, 'UNAUTHORIZED');

  const createEventAttempt = await agent
    .post('/api/admin/events')
    .send({
      title: 'Nope',
      startsAt: new Date(Date.now() + 86400000).toISOString(),
      priceRing1: 1,
      priceRing2: 1,
      priceRing3: 1,
      capacityRing1: 1,
      capacityRing2: 0,
      capacityRing3: 0,
    })
    .expect(403);
  assert.equal(createEventAttempt.body.error.code, 'FORBIDDEN');
});

test('admin session can read admin endpoints', async () => {
  const agent = request.agent(context.app);
  await agent
    .post('/api/auth/login')
    .send({ email: admin.email, password: ADMIN_PASSWORD })
    .expect(200);
  await agent.get('/api/admin/events').expect(200);
  await agent.get('/api/admin/reservations').expect(200);
  await agent.get('/api/admin/audit').expect(200);
});

test('malformed JSON receives a consistent 400 error', async () => {
  const response = await request(context.app)
    .post('/api/auth/login')
    .set('Content-Type', 'application/json')
    .send('{"broken"')
    .expect(400);
  assert.equal(response.body.error.code, 'INVALID_JSON');
});

test('unknown API routes return JSON 404 and unknown admin objects are 404', async () => {
  const response = await request(context.app).get('/api/does-not-exist').expect(404);
  assert.equal(response.body.error.code, 'NOT_FOUND');

  const agent = request.agent(context.app);
  await agent
    .post('/api/auth/login')
    .send({ email: admin.email, password: ADMIN_PASSWORD })
    .expect(200);
  const timeline = await agent.get('/api/admin/audit/timeline/999999').expect(404);
  assert.equal(timeline.body.error.code, 'RESERVATION_NOT_FOUND');
});
