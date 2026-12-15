import { randomBytes } from 'node:crypto';
import express from 'express';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';

/**
 * Locally simulated payment gateway.
 *
 * This is an external-service substitute with an explicit contract so the checkout
 * flow can be exercised without accounts, costs, or network flakiness:
 *   POST /charge  { amount, currency, reservationId, idempotencyKey, faultMode? }
 *   POST /refund  { chargeId, amount, idempotencyKey }
 *   GET  /health
 *   GET  /        service information (the ticketing UI is a different port)
 *
 * faultMode "decline" returns 402; "timeout" deliberately stalls beyond the caller's
 * timeout. Both endpoints are idempotent by idempotencyKey.
 */
export function createPaymentApp({ timeoutDelayMs = 5000, chargeDelayMs = 0 } = {}) {
  const app = express();
  const charges = new Map();
  const refunds = new Map();

  app.use(express.json({ limit: '32kb' }));

  const fail = (res, status, code, message) =>
    res.status(status).json({ error: { code, message } });

  app.get('/', (_req, res) =>
    res.json({
      service: 'mock-payment',
      status: 'ok',
      message:
        'This is the bundled payment simulator, not the ticketing UI. Open the app on PORT (default 3000).',
      endpoints: {
        health: 'GET /health',
        charge: 'POST /charge',
        refund: 'POST /refund',
      },
    }),
  );

  app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'mock-payment' }));

  app.post('/charge', async (req, res) => {
    const { amount, currency, reservationId, idempotencyKey, faultMode } = req.body ?? {};
    if (!Number.isInteger(amount) || amount <= 0) {
      return fail(res, 400, 'INVALID_AMOUNT', 'amount must be a positive integer in minor units.');
    }
    if (typeof currency !== 'string' || currency.length < 3 || currency.length > 8) {
      return fail(res, 400, 'INVALID_CURRENCY', 'currency is required.');
    }
    if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.length > 120) {
      return fail(res, 400, 'INVALID_IDEMPOTENCY_KEY', 'idempotencyKey is required.');
    }

    if (charges.has(idempotencyKey)) {
      return res.json(charges.get(idempotencyKey));
    }

    const mode = faultMode || req.get('x-fault') || 'none';
    if (mode === 'decline') {
      return fail(res, 402, 'CARD_DECLINED', 'The simulated card was declined.');
    }
    if (mode === 'timeout') {
      await new Promise((resolve) => setTimeout(resolve, timeoutDelayMs));
      if (res.writableEnded) return undefined;
    }
    if (chargeDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, chargeDelayMs));
      if (res.writableEnded) return undefined;
    }

    const charge = {
      chargeId: `ch_${randomBytes(8).toString('hex')}`,
      reservationId,
      amount,
      currency,
      status: 'captured',
    };
    charges.set(idempotencyKey, charge);
    return res.status(201).json(charge);
  });

  app.post('/refund', (req, res) => {
    const { chargeId, amount, idempotencyKey } = req.body ?? {};
    if (!chargeId || !idempotencyKey) {
      return fail(res, 400, 'INVALID_REQUEST', 'chargeId and idempotencyKey are required.');
    }
    if (refunds.has(idempotencyKey)) {
      return res.json(refunds.get(idempotencyKey));
    }
    const charge = [...charges.values()].find((item) => item.chargeId === chargeId);
    if (!charge) {
      return fail(res, 404, 'CHARGE_NOT_FOUND', 'Unknown charge.');
    }
    const refund = {
      refundId: `rf_${randomBytes(8).toString('hex')}`,
      chargeId,
      amount: Number.isInteger(amount) ? amount : charge.amount,
      currency: charge.currency,
      status: 'refunded',
    };
    refunds.set(idempotencyKey, refund);
    return res.status(201).json(refund);
  });

  return app;
}

export function startPaymentApp(options = {}) {
  const app = createPaymentApp(options);
  return new Promise((resolve, reject) => {
    const server = app.listen(options.port ?? 0, '127.0.0.1');

    function onListening() {
      server.removeListener('error', onError);
      const address = server.address();
      if (!address) {
        reject(new Error('Payment service reported "listening" without an address.'));
        return;
      }
      resolve({ app, server, port: address.port });
    }

    function onError(error) {
      server.removeListener('listening', onListening);
      reject(error);
    }

    server.once('listening', onListening);
    server.once('error', onError);
  });
}

const isMain = import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
if (isMain) {
  const config = loadConfig();
  startPaymentApp({ port: config.paymentPort }).then(({ port }) => {
    console.log(`Mock payment service listening on http://127.0.0.1:${port}`);
  });
}
