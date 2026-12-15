export class PaymentError extends Error {
  constructor(code, message, status = 502) {
    super(message);
    this.name = 'PaymentError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Integration contract with the payment gateway (mock or real):
 *   POST {baseUrl}/charge  { amount, currency, reservationId, idempotencyKey, faultMode? }
 *   POST {baseUrl}/refund  { chargeId, amount, idempotencyKey }
 * Both endpoints are idempotent by idempotencyKey. Non-2xx responses carry
 * { error: { code, message } }.
 */
export function createPaymentClient({ baseUrl, timeoutMs = 2000, faultMode = 'none' }) {
  async function call(path, payload) {
    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timeout =
        error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.code === 23;
      throw new PaymentError(
        timeout ? 'PAYMENT_TIMEOUT' : 'PAYMENT_UNAVAILABLE',
        timeout
          ? 'The payment service did not answer in time.'
          : 'The payment service is unavailable.',
      );
    }

    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }

    if (!response.ok) {
      throw new PaymentError(
        data?.error?.code || 'PAYMENT_FAILED',
        data?.error?.message || 'The payment was not accepted.',
        402,
      );
    }
    return data;
  }

  return {
    charge({ amount, currency, reservationId, idempotencyKey }) {
      return call('/charge', {
        amount,
        currency,
        reservationId,
        idempotencyKey,
        faultMode,
      });
    },
    refund({ chargeId, amount, idempotencyKey }) {
      return call('/refund', { chargeId, amount, idempotencyKey });
    },
  };
}
