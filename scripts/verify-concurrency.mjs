import { PASSWORD, sleep, startStack, uniqueEmail, writeEvidence } from './lib.mjs';

const CONTENDERS = 20;
let failures = 0;

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`PASS  ${label}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function firstExperiment() {
  const stack = await startStack({ holdSeconds: 60 });
  try {
    const admin = await stack.createAdmin();
    const event = await stack.makeEvent({
      admin,
      title: 'CON one seat',
      capacities: [1, 0, 0],
      prices: [5000, 0, 0],
    });

    const cookies = [];
    for (let index = 0; index < CONTENDERS; index += 1) {
      const email = uniqueEmail(`contender-${index}`);
      await stack.createUser({ email });
      cookies.push(await stack.login(email, PASSWORD));
    }

    const started = Date.now();
    const results = await Promise.all(
      cookies.map((cookie) =>
        stack.api(cookie, '/reservations', {
          method: 'POST',
          body: { eventId: event.id, ring: 1, quantity: 1 },
        }),
      ),
    );
    const elapsedMs = Date.now() - started;

    const winners = results.filter((result) => result.status === 201);
    const rejected = results.filter((result) => result.status === 409);
    const active = await stack.models.ReservationSeat.count({
      where: { eventId: event.id, activeSlot: 1 },
    });
    const held = await stack.models.Reservation.count({
      where: { eventId: event.id, status: 'HELD' },
    });
    const tickets = await stack.models.Ticket.count({ where: { eventId: event.id } });

    check(`exactly one of ${CONTENDERS} concurrent holds wins`, winners.length === 1, `winners=${winners.length}`);
    check('the remaining requests are rejected with 409', rejected.length === CONTENDERS - 1, `rejected=${rejected.length}`);
    check('rejections use the INSUFFICIENT_CAPACITY code', rejected.every((result) => result.data?.error?.code === 'INSUFFICIENT_CAPACITY'));
    check('the database holds exactly one active seat allocation', active === 1, `active=${active}`);
    check('exactly one HELD reservation exists', held === 1, `held=${held}`);
    check('no tickets are issued before payment', tickets === 0, `tickets=${tickets}`);

    console.log(
      `      ${CONTENDERS} simultaneous requests against ${event.title}: ` +
        `${winners.length} success, ${rejected.length} conflict, ${elapsedMs} ms wall time.`,
    );

    return {
      eventId: event.id,
      contenders: CONTENDERS,
      winners: winners.length,
      rejected: rejected.length,
      activeAllocations: active,
      heldReservations: held,
      tickets,
      elapsedMs,
      winnerReservationId: winners[0]?.data?.reservation?.id ?? null,
    };
  } finally {
    await stack.close();
  }
}

async function secondExperiment() {
  const stack = await startStack({
    holdSeconds: 1,
    paymentTimeoutMs: 3000,
    paymentOptions: { chargeDelayMs: 1200 },
  });
  try {
    const admin = await stack.createAdmin();
    const event = await stack.makeEvent({
      admin,
      title: 'CON expiry race',
      capacities: [1, 0, 0],
    });
    const email = uniqueEmail('expiry-racer');
    await stack.createUser({ email });
    const cookie = await stack.login(email, PASSWORD);

    const hold = await stack.api(cookie, '/reservations', {
      method: 'POST',
      body: { eventId: event.id, ring: 1, quantity: 1 },
    });
    check('the hold is created before the race', hold.status === 201, `status=${hold.status}`);
    const reservationId = hold.data?.reservation?.id;

    await sleep(100);
    const confirmation = await stack.api(cookie, `/reservations/${reservationId}/confirm`, {
      method: 'POST',
    });
    check('a confirmation that lost the expiry race is rejected', confirmation.status === 409, `status=${confirmation.status}`);
    check('the rejection code is HOLD_EXPIRED', confirmation.data?.error?.code === 'HOLD_EXPIRED');

    const row = await stack.models.Reservation.findByPk(reservationId);
    const active = await stack.models.ReservationSeat.count({
      where: { reservationId, activeSlot: 1 },
    });
    const tickets = await stack.models.Ticket.count({ where: { reservationId } });
    const actions = (
      await stack.models.AuditLog.findAll({
        where: { reservationId },
        order: [['id', 'ASC']],
      })
    ).map((log) => log.action);

    check('the reservation ends in EXPIRED', row.status === 'EXPIRED', `status=${row.status}`);
    check('its seats are released', active === 0, `active=${active}`);
    check('no tickets are issued', tickets === 0, `tickets=${tickets}`);
    check('the captured payment is refunded in the audit trail', actions.includes('payment.refunded'), actions.join(', '));
    check('the expiry itself is audited', actions.includes('reservation.expired'));

    const rebook = await stack.api(cookie, '/reservations', {
      method: 'POST',
      body: { eventId: event.id, ring: 1, quantity: 1 },
    });
    check('the released seat can be booked again', rebook.status === 201, `status=${rebook.status}`);

    return {
      reservationId,
      confirmationStatus: confirmation.status,
      confirmationCode: confirmation.data?.error?.code ?? null,
      reservationStatus: row.status,
      activeAllocations: active,
      tickets,
      auditActions: actions,
      rebookStatus: rebook.status,
    };
  } finally {
    await stack.close();
  }
}

try {
  const oneSeat = await firstExperiment();
  const expiryRace = await secondExperiment();
  const evidence = {
    generatedAt: new Date().toISOString(),
    experiment: 'CON — concurrency and consistency',
    result: failures === 0 ? 'PASS' : 'FAIL',
    oneSeat,
    expiryRace,
  };
  const file = writeEvidence('concurrency.json', evidence);
  console.log(`\nEvidence written to ${file}`);
  console.log(failures === 0 ? 'CON verification PASSED' : `CON verification FAILED (${failures} check(s))`);
  process.exit(failures === 0 ? 0 : 1);
} catch (error) {
  console.error('CON verification crashed:', error);
  process.exit(1);
}
