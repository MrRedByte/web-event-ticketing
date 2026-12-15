# Testing, Coverage and Gaps

## Commands

```bash
npm test             # unit + integration (61 tests)
npm run test:unit    # 19 unit tests
npm run test:integration  # 42 integration tests
npm run test:e2e     # 1 Puppeteer end-to-end workflow
npm run coverage     # c8 report + coverage/index.html
npm run verify:con   # CON evidence script
npm run verify:aud   # AUD evidence script
npm run load         # three-level capacity experiment
```

The Node built-in test runner is used with `--test-concurrency=1`. Each integration file starts its own app on a temporary SQLite file and its own mock gateway on an ephemeral port; `scripts/lib.mjs` does the same for verification scripts. This avoids cross-file interference on a single-writer database. `close()` removes the database, WAL and SHM files.

## Test inventory

### Unit (19)

| File | Focus |
| --- | --- |
| `test/unit/tiers.test.js` (3) | Multipliers, integer rounding, tier limits, unknown tier rejection |
| `test/unit/reservation-state.test.js` (5) | Four states, exact transition table, terminal states, repeated/invalid transitions |
| `test/unit/password.test.js` (3) | Salted scrypt format, unique salts, correct/wrong passwords, malformed hashes |
| `test/unit/validation.test.js` (8) | Object/string/email/integer/enum/date parsing, id parsing, pagination and sort whitelists |

### Integration (42)

| File | Focus |
| --- | --- |
| `test/integration/auth.test.js` (8) | Registration, duplicate/validation errors, login/logout, cookie flags, authorization, malformed JSON, JSON 404 |
| `test/integration/events.test.js` (6) | Event creation and seat materialization, draft visibility, capacity/price/date validation, tier prices, search/sort/pagination, status transitions |
| `test/integration/reservations.test.js` (13) | Hold and availability, tier limits, confirm/tickets/idempotency, ownership 404s, cancellation and rebooking, expired holds, declined/timeout payments, status filters, past events, sweeper |
| `test/integration/concurrency.test.js` (4) | 20 holds vs 1 seat, 20 simultaneous confirmations, expiry-vs-confirmation refund race, repeated cancellation |
| `test/integration/audit.test.js` (5) | Full lifecycle reconstruction, filters/pagination, failed-login rows, authorization, trigger immutability |
| `test/integration/payment-service.test.js` (6) | Health, charge idempotency and validation, decline mode, refunds, artificial delay |

### End-to-end (1 workflow)

`test/e2e/workflow.test.js` launches headless Chrome against a real app and covers:

1. theme toggle and persistence of the DOM state;
2. registration with tier selection;
3. admin login and event creation through the form;
4. member login, event discovery, hold, payment;
5. unique ticket code on the tickets page;
6. cancellation of the confirmed reservation and cancelled ticket;
7. admin audit timeline containing all six lifecycle actions;
8. admin event list, reservation list and audit-log pages render their tables and filters;
9. a 390 px viewport sanity check.

## Coverage

Measured with `npm run coverage` on Node 24.22.3 (backend `src/**`, excluding `src/server.js` and `src/seed.js`):

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| **All included** | **93.93%** | **82.20%** | **97.59%** | **93.93%** |
| `src` (app/config/db/errors/models/payment/serializers/validation) | 96.03% | 85.71% | 100% | 96.03% |
| `src/auth` | 94.11% | 92.00% | 100% | 94.11% |
| `src/domain` | 100% | 100% | 100% | 100% |
| `src/routes` | 94.45% | 81.81% | 100% | 94.45% |
| `src/services` | 91.42% | 76.11% | 93.54% | 91.42% |

Both proposed thresholds are exceeded (≥70% statements, ≥60% branches). The HTML report is generated in `coverage/` (git-ignored).

### Exclusions and why

- `src/server.js`: process bootstrap, signal handlers and the live sweeper timer; exercised manually and by E2E startup, but not deterministically unit-testable without spawning processes.
- `src/seed.js`: one-off demo data generator; its output is verified by running `npm run seed` and by the scripts.
- Frontend `public/**`: not instrumented by c8. Behaviour is covered by the Puppeteer workflow and manual checks; no frontend unit tests are claimed.
- Generated coverage output, `node_modules`, dependencies and documentation are excluded.

### Notable uncovered or lightly covered code

| Area | Risk | Mitigation |
| --- | --- | --- |
| `src/routes/tickets.js` `GET /:id` (75% statements) | A future ownership regression in single-ticket reads | Ticket list ownership and admin timeline are covered; add a focused test before extending ticket features |
| `src/errors.js` some fallback branches | Rare internal-error formatting paths | The common 400/401/402/403/404/409/502 paths are exercised |
| `src/routes/admin.js` date-range and actor filters | Admin-only queries not all covered | Manual smoke checks; low data-safety risk, but add tests when changing filters |
| Frontend views | DOM regressions outside the E2E path | E2E covers the primary member/admin journey; manual responsive/theme checks |
| Payment timeout/refund failures | External-style failure paths | Timeout, decline and expiry-refund are covered; refund-network failure remains a documented limitation |
| Multi-process concurrency | The process mutex does not coordinate instances | Documented in ADR 0001; single-process deployment is the stated scope |

## CON evidence

`npm run verify:con` (also encoded in tests):

- 20 concurrent holds against a 1-seat event → 1 × `201`, 19 × `409 INSUFFICIENT_CAPACITY`, 1 active allocation, 1 held reservation, 0 tickets.
- Expiry-vs-confirmation race → `409 HOLD_EXPIRED`, reservation `EXPIRED`, 0 active allocations, 0 tickets, audit contains `payment.succeeded` and `payment.refunded`, and the seat can be rebooked.

`docs/evidence/concurrency.json` stores the exact run.

## AUD evidence

`npm run verify:aud` confirms:

- exact lifecycle order: `reservation.held`, `payment.succeeded`, `reservation.confirmed`, `ticket.issued`, `reservation.cancelled`, `ticket.cancelled`;
- actor identity and payment reference in the reconstruction;
- member `403` and anonymous `401` on audit endpoints;
- no HTTP mutation endpoint;
- SQLite triggers reject ORM `UPDATE` and `DELETE`.

`docs/evidence/audit-timeline.json` stores the reconstruction.

## Reproducing the reported numbers

1. `npm ci` (or `npm install`).
2. `npm test` and `npm run test:e2e`.
3. `npm run coverage`.
4. `npm run verify:con` and `npm run verify:aud`.
5. `npm run load` (default levels `25,100,250`; override with `LOAD_LEVELS` and disable confirmation with `LOAD_CONFIRM=0`).

Recorded environment: Node v24.22.3, Linux 7.3.8, AMD Ryzen 7 4800H, 16 logical CPUs, 15 GB RAM, SQLite WAL with serialized writes. Do not compare raw throughput across different machines.
