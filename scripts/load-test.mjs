import os from 'node:os';
import { PASSWORD, percentile, startStack, uniqueEmail, writeEvidence } from './lib.mjs';

const LEVELS = (process.env.LOAD_LEVELS || '25,100,250')
  .split(',')
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isInteger(value) && value > 0);
const CONFIRM = process.env.LOAD_CONFIRM !== '0';

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) console.log(`  PASS  ${label}`);
  else {
    failures += 1;
    console.error(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function summarize(label, timings) {
  const sorted = [...timings].sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  const result = {
    requests: sorted.length,
    minMs: sorted[0] ?? 0,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: sorted[sorted.length - 1] ?? 0,
    meanMs: Math.round((total / Math.max(1, sorted.length)) * 10) / 10,
  };
  console.log(
    `  ${label}: n=${result.requests} mean=${result.meanMs}ms p50=${result.p50Ms}ms ` +
      `p95=${result.p95Ms}ms p99=${result.p99Ms}ms max=${result.maxMs}ms`,
  );
  return result;
}

const stack = await startStack({ holdSeconds: 300, paymentTimeoutMs: 5000 });
const levels = [];
try {
  const admin = await stack.createAdmin();

  for (const users of LEVELS) {
    console.log(`\n=== Load level: ${users} concurrent members ===`);
    const levelStarted = performance.now();
    const cpuStart = process.cpuUsage();
    const rssStartMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
    const event = await stack.makeEvent({
      admin,
      title: `Load level ${users}`,
      capacities: [users, 0, 0],
      prices: [10000, 0, 0],
    });

    const cookies = [];
    const loginTimings = [];
    for (let index = 0; index < users; index += 1) {
      const email = uniqueEmail(`load-${users}-${index}`);
      await stack.createUser({ email });
      const started = performance.now();
      cookies.push(await stack.login(email, PASSWORD));
      loginTimings.push(Math.round(performance.now() - started));
    }

    const holdTimings = [];
    const holdStarted = performance.now();
    const holds = await Promise.all(
      cookies.map(async (cookie) => {
        const started = performance.now();
        const result = await stack.api(cookie, '/reservations', {
          method: 'POST',
          body: { eventId: event.id, ring: 1, quantity: 1 },
        });
        holdTimings.push(Math.round(performance.now() - started));
        return result;
      }),
    );
    const holdWallMs = Math.round(performance.now() - holdStarted);

    const created = holds.filter((result) => result.status === 201);
    const conflicts = holds.filter((result) => result.status === 409);
    const unexpected = holds.filter((result) => result.status !== 201 && result.status !== 409);
    check(`${users} simultaneous holds all succeed`, created.length === users, `created=${created.length}`);
    check('no request fails unexpectedly', unexpected.length === 0, `unexpected=${unexpected.length}`);
    check('no request is rejected when capacity is sufficient', conflicts.length === 0, `conflicts=${conflicts.length}`);

    const active = await stack.models.ReservationSeat.count({
      where: { eventId: event.id, activeSlot: 1 },
    });
    const seatIds = await stack.models.ReservationSeat.findAll({
      where: { eventId: event.id, activeSlot: 1 },
      attributes: ['seatId'],
      raw: true,
    });
    check('one active allocation exists per reservation', active === users, `active=${active}`);
    check('no seat is allocated twice', new Set(seatIds.map((row) => row.seatId)).size === active);

    const loginStats = summarize('login latency', loginTimings);
    const holdStats = summarize('hold latency', holdTimings);
    const holdThroughput = Math.round((users / holdWallMs) * 1000 * 10) / 10;
    console.log(`  hold throughput: ${holdThroughput} requests/second (wall ${holdWallMs} ms)`);

    let confirmStats = null;
    let confirmWallMs = null;
    let ticketCount = null;
    if (CONFIRM) {
      const winners = holds
        .map((result, index) => ({ result, cookie: cookies[index] }))
        .filter((entry) => entry.result.status === 201);
      const confirmTimings = [];
      const confirmStarted = performance.now();
      const confirmations = await Promise.all(
        winners.map(async ({ result, cookie }) => {
          const started = performance.now();
          const confirmation = await stack.api(
            cookie,
            `/reservations/${result.data.reservation.id}/confirm`,
            { method: 'POST' },
          );
          confirmTimings.push(Math.round(performance.now() - started));
          return confirmation;
        }),
      );
      confirmWallMs = Math.round(performance.now() - confirmStarted);
      const confirmed = confirmations.filter((result) => result.status === 200);
      check('all concurrent confirmations succeed', confirmed.length === users, `confirmed=${confirmed.length}`);
      ticketCount = await stack.models.Ticket.count({ where: { eventId: event.id } });
      check('exactly one ticket is issued per seat', ticketCount === users, `tickets=${ticketCount}`);
      confirmStats = summarize('confirmation latency', confirmTimings);
      console.log(
        `  confirmation throughput: ${Math.round((users / confirmWallMs) * 1000 * 10) / 10} requests/second (wall ${confirmWallMs} ms)`,
      );
    }

    levels.push({
      users,
      usage: {
        wallMs: Math.round(performance.now() - levelStarted),
        cpuUserMs: Math.round(process.cpuUsage(cpuStart).user / 1000),
        cpuSystemMs: Math.round(process.cpuUsage(cpuStart).system / 1000),
        rssStartMb,
        rssEndMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      },
      hold: { ...holdStats, throughputPerSecond: holdThroughput, wallMs: holdWallMs },
      login: loginStats,
      confirm: confirmStats
        ? {
            ...confirmStats,
            throughputPerSecond: Math.round((users / confirmWallMs) * 1000 * 10) / 10,
            wallMs: confirmWallMs,
          }
        : null,
      counts: { created: created.length, conflicts: conflicts.length, activeAllocations: active, tickets: ticketCount },
    });
  }

  const evidence = {
    generatedAt: new Date().toISOString(),
    experiment: 'capacity / load test — three levels',
    load: { levels: LEVELS, confirm: CONFIRM },
    environment: {
      node: process.version,
      platform: `${os.platform()} ${os.release()}`,
      cpu: os.cpus()[0]?.model ?? 'unknown',
      cpuCount: os.cpus().length,
      memoryGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      database: 'SQLite (WAL, serialized write transactions)',
    },
    result: failures === 0 ? 'PASS' : 'FAIL',
    levels,
  };
  const file = writeEvidence('load-test.json', evidence);
  console.log(`\nEvidence written to ${file}`);
  console.log(failures === 0 ? 'Load test PASSED' : `Load test FAILED (${failures} check(s))`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (error) {
  console.error('Load test crashed:', error);
  process.exitCode = 1;
} finally {
  await stack.close();
}
