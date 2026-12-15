import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPaymentApp } from '../../src/payment-service.js';

let payment;
let baseUrl;

before(async () => {
  payment = await startPaymentApp({ timeoutDelayMs: 50, chargeDelayMs: 0 });
  baseUrl = `http://127.0.0.1:${payment.port}`;
});

after(() => {
  payment.server.close();
});

async function post(path, body, headers = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  return { status: response.status, data };
}

test('health and root endpoints respond', async () => {
  const root = await fetch(`${baseUrl}/`);
  assert.equal(root.status, 200);
  const rootData = await root.json();
  assert.equal(rootData.service, 'mock-payment');
  assert.equal(rootData.endpoints.charge, 'POST /charge');

  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', service: 'mock-payment' });

  await assert.rejects(
    startPaymentApp({ port: payment.port }),
    (error) => error.code === 'EADDRINUSE',
  );
});

test('charge succeeds and is idempotent by key', async () => {
  const payload = {
    amount: 15000,
    currency: 'RON',
    reservationId: 1,
    idempotencyKey: 'charge-idempotent-1',
  };
  const first = await post('/charge', payload);
  assert.equal(first.status, 201);
  assert.match(first.data.chargeId, /^ch_[0-9a-f]{16}$/);
  assert.equal(first.data.amount, 15000);
  assert.equal(first.data.status, 'captured');

  const second = await post('/charge', payload);
  assert.equal(second.status, 200);
  assert.equal(second.data.chargeId, first.data.chargeId);
});

test('charge validates amount, currency, and idempotency key', async () => {
  const missingAmount = await post('/charge', { currency: 'RON', idempotencyKey: 'x' });
  assert.equal(missingAmount.status, 400);
  assert.equal(missingAmount.data.error.code, 'INVALID_AMOUNT');

  const badCurrency = await post('/charge', { amount: 10, currency: 'R', idempotencyKey: 'x2' });
  assert.equal(badCurrency.status, 400);
  assert.equal(badCurrency.data.error.code, 'INVALID_CURRENCY');

  const noKey = await post('/charge', { amount: 10, currency: 'RON' });
  assert.equal(noKey.status, 400);
  assert.equal(noKey.data.error.code, 'INVALID_IDEMPOTENCY_KEY');
});

test('decline fault mode returns 402 and does not store a charge', async () => {
  const declined = await post('/charge', {
    amount: 1000,
    currency: 'RON',
    reservationId: 2,
    idempotencyKey: 'declined-key',
    faultMode: 'decline',
  });
  assert.equal(declined.status, 402);
  assert.equal(declined.data.error.code, 'CARD_DECLINED');

  const retry = await post('/charge', {
    amount: 1000,
    currency: 'RON',
    reservationId: 2,
    idempotencyKey: 'declined-key',
  });
  assert.equal(retry.status, 201);
});

test('refunds are idempotent and require a known charge', async () => {
  const charge = await post('/charge', {
    amount: 5000,
    currency: 'RON',
    reservationId: 3,
    idempotencyKey: 'refund-source',
  });
  assert.equal(charge.status, 201);

  const payload = {
    chargeId: charge.data.chargeId,
    amount: 5000,
    idempotencyKey: 'refund-1',
  };
  const first = await post('/refund', payload);
  assert.equal(first.status, 201);
  assert.match(first.data.refundId, /^rf_[0-9a-f]{16}$/);
  assert.equal(first.data.status, 'refunded');

  const second = await post('/refund', payload);
  assert.equal(second.status, 200);
  assert.equal(second.data.refundId, first.data.refundId);

  const unknown = await post('/refund', {
    chargeId: 'ch_missing',
    idempotencyKey: 'refund-unknown',
  });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.data.error.code, 'CHARGE_NOT_FOUND');

  const invalid = await post('/refund', { chargeId: charge.data.chargeId });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.error.code, 'INVALID_REQUEST');
});

test('charge delay supports the confirmation-versus-expiration race experiment', async () => {
  const slow = await startPaymentApp({ chargeDelayMs: 80 });
  try {
    const started = Date.now();
    const response = await fetch(`http://127.0.0.1:${slow.port}/charge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        amount: 100,
        currency: 'RON',
        reservationId: 4,
        idempotencyKey: 'slow-charge',
      }),
    });
    assert.equal(response.status, 201);
    assert.ok(Date.now() - started >= 70);
  } finally {
    slow.server.close();
  }
});
