# Package CON — Concurrency and Consistency

## Requirement

Concurrent operations against a shared limited resource, with integrity enforced by the server and database. Required verification: at least 20 concurrent requests against insufficient capacity, with response and persisted-state checks proving no over-allocation.

## Implementation

| Concern | Code | Mechanism |
| --- | --- | --- |
| One active owner per seat | `src/models.js` (`ReservationSeat`) | Unique index `uniq_active_seat` on `(seatId, activeSlot)`; `activeSlot=1` while active, `NULL` after release |
| Atomic seat selection | `src/services/reservations.js` (`createReservation`) | Free seats selected with a `NOT EXISTS` active-allocation filter inside `BEGIN IMMEDIATE`; reservation and allocation rows inserted in the same transaction |
| Serialized writers | `src/services/transactions.js` | In-process promise queue + Sequelize `IMMEDIATE` transaction + bounded `SQLITE_BUSY` retry |
| SQLite tuning | `src/db.js` | WAL journal, `foreign_keys=ON`, `busy_timeout=5000` |
| State transitions | `src/services/reservations.js` | Guarded `UPDATE ... WHERE status = 'HELD'`; row-count check; second confirmation returns existing state |
| Payment race | `confirmReservation` | Charge outside transaction, re-check expiry/status inside a new immediate transaction, refund and release when the hold lost |
| Duplicate tickets | `src/models.js` (`Ticket`) | Unique `(reservationId, seatId)` and unique ticket code |
| Expiry | `expireDueReservations` | Per-reservation transaction releases allocations and audits |

### Why the client cannot over-allocate

- The member submits only `eventId`, `ring` and `quantity`; seat ids and prices are server-derived.
- Availability is computed from active allocation rows, not from a mutable counter that could drift.
- The unique index remains authoritative even if a future service path forgets a query filter.
- The transaction takes the write lock before the free-seat read, so two writers cannot both observe the same free seat.

## Required verification

### Automated test

`test/integration/concurrency.test.js`:

1. 20 users hold 1 seat concurrently → exactly one `201`, 19 `409 INSUFFICIENT_CAPACITY`, 1 active allocation, 1 held reservation, 0 tickets.
2. 20 simultaneous confirmations of one reservation → all return `200` (idempotent), exactly 2 tickets for a 2-seat hold.
3. Expiry vs confirmation with an artificially slow gateway → `409 HOLD_EXPIRED`, `EXPIRED`, 0 allocations, 0 tickets, `payment.succeeded` + `payment.refunded` audited, seat rebookable.
4. Repeated cancellation → second request `409 INVALID_STATE`, no double release.

### Reproducible evidence

```bash
npm run verify:con
```

Writes `docs/evidence/concurrency.json`. Latest run:

- 20 concurrent holds vs 1 seat: 1 success, 19 conflicts, 1 active allocation, 209 ms wall time.
- Expiry race: confirmation `409 HOLD_EXPIRED`, status `EXPIRED`, 0 active allocations, 0 tickets, audit `[reservation.held, reservation.expired, payment.succeeded, payment.refunded]`, rebooking `201`.

### Load evidence

`npm run load` (see `docs/evidence/load-test.json`) runs 25/100/250 concurrent members. All consistency checks pass: one allocation per member, no duplicate seat, one ticket per seat after confirmation. At 250 members, hold p95 is about 1.7 s and throughput 136 req/s; this is the cost of serializing SQLite writes.

## Alternatives and reasoning

| Alternative | Trade-off | Outcome |
| --- | --- | --- |
| In-memory lock only | Fast, but lost on restart, bypassed by other paths, wrong with multiple processes | Rejected |
| Optimistic version per seat | Avoids long write transactions, but needs retry loops and careful release handling | Rejected as more complex |
| PostgreSQL row locks / serializable | Scales across processes, stronger under contention | Not selected for zero-setup scope; documented as the scaling path |
| Counter-based availability | Simple reads, but drift and race-prone unless updated in the same locked transaction | Rejected; active rows are the source of truth |
| **Immediate transactions + unique index + serialized writer** | Lower write throughput, single-process assumption | **Selected** |

## Limitations

- The write mutex is process-local. Multiple Node processes on one SQLite file are not coordinated; PostgreSQL or a shared writer is required to scale out.
- Serialized writes bound throughput; SQLite is unsuitable for high write concurrency regardless of application design.
- The UI selects a ring and quantity, not specific seat numbers; contention is still exercised at the seat-allocation level.
- Payment is simulated. A real gateway would add reconciliation, webhooks and retry/idempotency complexity.
- No fairness/queueing: winners are determined by transaction order, not by request time.

## Rubric mapping

- **Correct implementation:** unique active-seat constraint, immediate transactions, guarded transitions, refund-on-lost-race.
- **Reproducible tests/evidence:** 4 concurrency tests, verification script, JSON evidence, three-level load report.
- **Alternatives/reasoning:** ADR 0001 documents options, selection and SQLite limits.
- **Limitations:** single-process scope, throughput ceiling and real-payment gaps are explicit.
