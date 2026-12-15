# Architecture

## 1. Overview

```
Browser (vanilla ES modules, hash router)
   │  fetch JSON, signed session cookie
   ▼
Express 5 app (src/app.js)
   ├── /api/auth          registration, login, logout, me
   ├── /api/events        public published-event catalogue
   ├── /api/reservations  hold / confirm / cancel / list / detail
   ├── /api/tickets       member tickets
   └── /api/admin         events, reservations, audit, timeline
   │
   ├── Services: reservations, events, seats, availability, audit, payment client
   ├── Domain: tier rules, reservation state machine
   └── Sequelize 6 ── SQLite (WAL, foreign keys, busy timeout)
                         │
                         └── mock payment gateway :4000 (separate HTTP service)
```

The backend is a modular monolith: routes validate and translate HTTP, services own transactions and business rules, Sequelize models define the schema, and serializers produce public DTOs. There is no hidden state outside the database except the in-process write mutex and the browser session cookie.

## 2. Runtime processes

`src/server.js`:

1. loads configuration;
2. starts the mock payment gateway on `PAYMENT_PORT` unless `START_MOCK_PAYMENT=0`;
3. creates the Express app and database;
4. starts a sweeper every `SWEEP_INTERVAL_MS` that expires stale holds;
5. listens on `PORT`; `SIGINT`/`SIGTERM` stop the sweeper, HTTP server, gateway and database.

Tests and verification scripts use `createApp()` directly, so they do not start the sweeper; expiry is exercised explicitly through the confirmation path, the list/detail paths, or `expireDueReservations()`.

## 3. Data model

| Table | Key columns | Constraints / indexes |
| --- | --- | --- |
| `users` | `id`, `name`, `email`, `passwordHash`, `role`, `tier` | unique email; role ∈ {user, admin}; tier ∈ {VIP, REGULAR, REDUCED} |
| `events` | `id`, `title`, `description`, `startsAt`, `status`, `priceRing1..3`, `capacityRing1..3`, `createdById` | status ∈ {draft, published, cancelled}; index `(status, startsAt)` |
| `seats` | `id`, `eventId`, `ring`, `section`, `number`, `label` | unique `(eventId, ring, section, number)`; index `(eventId, ring)` |
| `reservations` | `id`, `userId`, `eventId`, `ring`, `quantity`, `unitPrice`, `totalPrice`, `currency`, `status`, `holdExpiresAt`, `confirmedAt`, `cancelledAt`, `paymentRef` | status ∈ four states; indexes on `(status, holdExpiresAt)`, `(userId, createdAt)`, `(eventId, status)` |
| `reservation_seats` | `id`, `reservationId`, `eventId`, `seatId`, `ring`, `price`, `activeSlot` | **unique `(seatId, activeSlot)`**, unique `(reservationId, seatId)`, index `(eventId, ring, activeSlot)` |
| `tickets` | `id`, `code`, `reservationId`, `eventId`, `seatId`, `userId`, `status`, `issuedAt`, `cancelledAt` | unique code, unique `(reservationId, seatId)`, index `(userId, status)` |
| `audit_logs` | `id`, `actorId`, `actorRole`, `action`, `entityType`, `entityId`, `reservationId`, `outcome`, `details`, `createdAt` | indexes on `(action, createdAt)`, `(entityType, entityId)`, `(reservationId, createdAt)`, `(actorId, createdAt)` |

All foreign keys are declared through Sequelize associations; `PRAGMA foreign_keys = ON` is set on startup.

### The active-seat invariant

`reservation_seats.activeSlot` is `1` while the row belongs to a `HELD` or `CONFIRMED` reservation and `NULL` after release. SQLite treats `NULL` values as distinct in unique indexes, so:

- at most one row with `(seatId, 1)` can exist → one active owner per seat;
- any number of released rows with `(seatId, NULL)` can accumulate as history;
- releasing a seat is a single `UPDATE ... SET activeSlot = NULL`, and reallocation inserts a new active row.

The invariant is enforced by the database, not by UI checks or service-level counting alone.

## 4. Reservation state machine

```
            confirm + payment
   HELD ───────────────────────► CONFIRMED
    │                                │
    │ cancel                         │ cancel
    ▼                                ▼
 CANCELLED ◄──────────────────── CANCELLED
    ▲
    │ expiry (sweeper / read / confirmation race)
   HELD ───────────────────────► EXPIRED
```

- `HELD → CONFIRMED`, `HELD → EXPIRED`, `HELD → CANCELLED`
- `CONFIRMED → CANCELLED`
- `EXPIRED` and `CANCELLED` are terminal

Implemented in `src/domain/reservation-state.js` and enforced in services with a guarded `UPDATE ... WHERE status = 'HELD'` plus state checks. Repeated confirmations return the existing confirmed reservation (idempotent); repeated cancellations return `409 INVALID_STATE`.

## 5. Core flows

### 5.1 Hold seats

1. Route validates `eventId`, `ring` (1–3) and integer `quantity`.
2. `createReservation` opens `BEGIN IMMEDIATE` (serialized in-process).
3. Loads the event; rejects missing/draft/cancelled/started events.
4. Enforces the tier seat limit and computes the tier price on the server.
5. Selects free seats with `NOT EXISTS` against active allocations, ordered by ring/section/number, limited to `quantity`.
6. Inserts `HELD` reservation plus one active `reservation_seats` row per seat.
7. Writes `reservation.held` audit row in the same transaction.
8. Returns the reservation DTO with seats.

If fewer seats than requested are free, the transaction aborts with `INSUFFICIENT_CAPACITY`; no partial allocation is committed.

### 5.2 Confirm and pay

1. Load the owned reservation; return immediately if already `CONFIRMED`.
2. Reject terminal states and pre-expired holds (expiring them first).
3. Charge the mock gateway outside the database transaction (network calls must not hold SQLite locks).
4. Open a new immediate transaction:
   - re-read the reservation;
   - if it is no longer `HELD`, or is expired, or the guarded update affects zero rows, expire it and refund the charge;
   - otherwise set `CONFIRMED`, create one ticket per active seat, write `payment.succeeded`, `reservation.confirmed` and `ticket.issued` audit rows.
5. If the hold lost the race, refund the captured charge and audit `payment.refunded` with `applied: false`.
6. Payment failures write `payment.failed` and leave the hold unchanged.

This “charge first, confirm atomically, refund on lost race” sequence avoids charging twice and avoids confirming an expired hold. The gateway is idempotent by `reservation:<id>:charge`, so a retry after a timeout returns the same charge.

### 5.3 Cancel

A guarded update from `HELD` or `CONFIRMED` to `CANCELLED` inside an immediate transaction releases all active allocations (`activeSlot = NULL`), cancels tickets, and writes `reservation.cancelled` plus `ticket.cancelled` audit rows. No payment refund is modelled for member-initiated cancellation in this scope; the mock charge remains recorded and the limitation is documented.

### 5.4 Expiry

`expireDueReservations()` selects due `HELD` reservations and expires each in its own transaction: status → `EXPIRED`, allocations released, `reservation.expired` audited. The same helper runs when a reservation list/detail is read, when confirmation meets an expired hold, and from the background sweeper.

## 6. CON — concurrency and consistency

**Problem:** many members may try to take the same limited seats at the same time. Availability reads followed by writes are vulnerable to time-of-check/time-of-use races.

**Design:**

1. **Database constraint:** unique `(seatId, activeSlot)` makes double allocation impossible, even if application logic is wrong.
2. **Immediate transactions:** every write transaction uses `BEGIN IMMEDIATE`, taking the write lock before reading free seats and before inserting allocations.
3. **Process-level write mutex:** Sequelize’s SQLite dialect opens a separate connection per transaction, so concurrent `BEGIN IMMEDIATE` attempts contend on SQLite’s file lock and can produce `SQLITE_BUSY`. `withImmediateTransaction` serializes write transactions in-process and retries busy errors with bounded backoff. This is correct for the single-process deployment and makes latency predictable.
4. **Guarded state updates:** transitions use `UPDATE ... WHERE status = <expected>` and check the affected row count, so two confirmations cannot both issue tickets.
5. **WAL and busy timeout:** `journal_mode=WAL` and `busy_timeout=5000` keep readers responsive and reduce spurious lock failures.

**Limitation:** this does not coordinate multiple Node processes sharing one SQLite file. Scaling out requires PostgreSQL (or another shared writer) and the same unique constraint and transaction boundaries. See `docs/adr/0001-con.md` and the measured evidence in `docs/evidence/concurrency.json`.

## 7. AUD — auditability and reconstruction

Every important action is written through `recordAudit()` in the **same transaction** as the state change (or immediately after for non-transactional events such as login). Each row records:

- actor id and role (or `system`), action name, entity type/id, reservation id where relevant, outcome (`success`/`failure`), timestamp, and JSON details (prices, seat ids, payment references, reasons).

Actions include registration/login/logout, event creation/publication, reservation held/confirmed/expired/cancelled, ticket issued/cancelled, and payment succeeded/failed/refunded/refund-failed.

**Immutability:** no HTTP route updates or deletes audit rows. SQLite triggers `audit_logs_no_update` and `audit_logs_no_delete` abort such statements with `audit_logs is append-only`, protecting against future application mistakes. `GET /api/admin/audit/timeline/:reservationId` reconstructs the reservation, its tickets and all related events in chronological order; the admin UI can download the JSON.

**Limitation:** a database administrator with direct file access can still modify the file. Cryptographic chaining or external log shipping is out of scope; see `docs/adr/0002-aud.md`.

## 8. HTTP layer and errors

- `express.json({ limit: '100kb' })` rejects oversized bodies.
- Validation helpers (`src/validation.js`) trim strings, normalize emails, parse integers, whitelist enum/sort fields and cap page sizes.
- `asyncHandler` forwards thrown errors to a single error handler.
- Error body: `{ error: { code, message, details? } }`. Unknown API routes return JSON `404`; unknown HTML routes serve the SPA shell.
- Sessions use `cookie-session` (signed, `HttpOnly`, `SameSite=Lax`, `Secure` in production). No bearer tokens or local-storage credentials are used.
- CORS is not enabled because the SPA is served from the same origin; cross-origin browser calls are outside the contract.
- DTO serializers never expose `passwordHash` or internal timestamps that are not needed.
- Security headers: CSP with `script-src 'self'`, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.

## 9. Frontend architecture

- `public/index.html` provides the shell (header, theme toggle, nav, account area, `#app`, footer).
- `public/js/app.js` is a hash router. Routes: `#/events`, `#/events/:id`, `#/login`, `#/register`, `#/reservations`, `#/reservations/:id`, `#/tickets`, `#/admin/events`, `#/admin/events/new`, `#/admin/reservations`, `#/admin/audit`, `#/admin/audit/timeline/:id`.
- Views are small ES modules under `public/js/views/`; each renders loading, success, empty and error states into `#app` and binds listeners.
- `api.js` wraps `fetch`, parses the consistent error shape and preserves cookies. `store.js` holds the current user/theme and dispatches `auth-changed`. `ui.js` provides escaping, formatting, badges, toasts, focus and busy-button helpers.
- The router records the active hash; `setContent()` ignores late writes from a stale view, so a slow request from a previous route cannot overwrite the page the user is now viewing.
- All user text is HTML-escaped; no third-party scripts or frameworks are loaded.
- Theme is stored in `localStorage`, defaults to the OS preference and applies through `data-theme` CSS variables.

## 10. Reliability and failure behaviour

- Payment decline/timeout are deterministic and leave the hold intact.
- Expiry-vs-confirmation race refunds the charge and releases seats.
- Unique constraints protect seats and tickets even under retries.
- Server shutdown closes the sweeper, servers and database.
- Seed and verification scripts are isolated from the development database except `demo:reservations`, which intentionally uses the running server.

## 11. Key alternatives considered

| Decision | Alternative | Why rejected |
| --- | --- | --- |
| SQLite + Sequelize | PostgreSQL | Zero setup and reproducible marking; relational constraints still demonstrable. Scaling limitation documented. |
| Immediate transactions + unique index | Application-level locks only | Locks do not survive crashes or protect other code paths; DB constraint is authoritative. |
| Charge then confirm with refund | Confirm then charge | Would issue tickets without captured payment or leave unpaid confirmed seats; refund path is bounded and audited. |
| Append-only audit table + triggers | Log files | Queryable, transactional with business state, and enforceable through SQL. |
| Vanilla ES modules + hash router | React + Vite | Smaller scope, no build step, easier inspection; documented as a deliberate deviation. |
