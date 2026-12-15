# Requirements and Acceptance Criteria

Source requirements: `req/mainREQ.md`, `req/00-general-specifications.md`, `req/01-architectural-challenges.md`, `req/tema3-event-ticketing.md`. Mandatory packages: **CON** and **AUD**.

## 1. Actors and permissions

| Actor | Capabilities |
| --- | --- |
| Visitor | Browse published upcoming events, search/sort/paginate, open event detail, register, log in |
| Member (`role=user`) | Everything a visitor can do, plus hold seats, confirm payment, view/cancel own reservations, view own tickets |
| Administrator (`role=admin`) | Everything a member can do, plus create events, publish/cancel events, list all reservations, read the audit log, reconstruct and export a reservation timeline |

Membership **tiers** are pricing/quota attributes, not roles:

| Tier | Price multiplier | Max seats per reservation | Demo account |
| --- | --- | --- | --- |
| VIP | 1.5× | 6 | `vip@example.com` |
| Regular | 1.0× | 4 | `regular@example.com` |
| Reduced | 0.5× | 2 | `reduced@example.com` |

The tier is chosen at registration. The server recalculates every price; client-supplied prices are ignored.

## 2. Domain scope

- One fixed stadium, reused by every event: Lower ring 20,000 seats, Middle ring 6,000, Upper ring 20,000 (46,000 numbered seats per full event).
- Multiple events with independent dates, descriptions, status, ring capacities and base prices.
- A reservation covers 1–N seats in **one** ring of one event for one member.
- Prices are stored and compared as integer minor units (bani), currency `RON`.
- A hold lasts 10 minutes by default (`HOLD_SECONDS`, configurable per environment). Expired holds release seats automatically.
- Payment is simulated by a local HTTP gateway with idempotent charge/refund and deterministic fault modes.
- Administrators are seeded; members register through the UI. Registrations cannot self-assign the admin role.

## 3. Core workflows and acceptance criteria

### WF1 — Registration, login and session

**Given** a visitor, **when** they register with a name, unique email, password of at least 8 characters and a tier, **then**

- the account is persisted with `role=user` and a salted scrypt hash;
- a signed `HttpOnly`, `SameSite=Lax` session cookie is set;
- the response contains the public user shape and never the password hash;
- duplicate emails return `409 EMAIL_TAKEN`; invalid fields return `400 VALIDATION_ERROR`;
- login with wrong credentials returns a generic `401` and writes a failure audit event;
- logout clears the session; `GET /api/auth/me` returns `{ user: null }` afterwards.

**Acceptance evidence:** `test/integration/auth.test.js`; E2E registration/login steps.

### WF2 — Discover events

**Given** published events, **when** a visitor lists events, **then**

- only `published` events with a future `startsAt` are returned by default;
- `search`, `when=upcoming|past|all`, `sort=startsAt|title|createdAt`, `order=asc|desc`, `page` and `pageSize` are supported and whitelisted;
- pagination metadata (`page`, `pageSize`, `total`, `totalPages`) is correct;
- drafts and cancelled events are hidden from non-admins and return `404` by id;
- each event exposes per-ring capacity, availability, base price and the caller's tier price.

**Acceptance evidence:** `test/integration/events.test.js`; UI event list and detail.

### WF3 — Hold seats

**Given** an authenticated member and an event with free seats, **when** they request `quantity` seats in a ring, **then**

- the request validates event existence, ring 1–3, integer quantity, tier seat limit, event status and event start;
- the server allocates specific free numbered seats inside a `BEGIN IMMEDIATE` transaction;
- a `HELD` reservation is created with `unitPrice`, `totalPrice`, `holdExpiresAt` and seat allocations;
- availability decreases immediately and the allocation is visible in reservation detail;
- insufficient availability returns `409 INSUFFICIENT_CAPACITY`; exceeding the tier limit returns `409 TIER_LIMIT`; a past event returns `409 EVENT_STARTED`;
- concurrent requests can never over-allocate a seat (see WF7).

**Acceptance evidence:** `test/integration/reservations.test.js`, `test/integration/concurrency.test.js`, `scripts/verify-concurrency.mjs`.

### WF4 — Pay, confirm and issue tickets

**Given** a `HELD` reservation that has not expired, **when** the member confirms it, **then**

- the server charges the mock gateway for the stored `totalPrice` with an idempotency key;
- a second transaction re-checks the reservation status, expiry, event status and seat allocations;
- the reservation becomes `CONFIRMED`, `paymentRef` is stored, and one ticket per allocated seat is issued with a unique `TKT-…` code;
- a repeated confirmation returns the confirmed reservation without creating extra tickets;
- a declined card returns `402 CARD_DECLINED` and leaves the hold intact;
- a gateway timeout returns `502 PAYMENT_TIMEOUT` and leaves the hold intact;
- if the hold expired while the payment was in flight, the server refunds the charge, expires the reservation, releases seats and returns `409 HOLD_EXPIRED`.

**Acceptance evidence:** `test/integration/reservations.test.js`, `test/integration/payment-service.test.js`, `scripts/verify-concurrency.mjs`; E2E payment step.

### WF5 — Cancel a hold or confirmed reservation

**Given** a member owning a `HELD` or `CONFIRMED` reservation, **when** they cancel it, **then**

- the reservation becomes `CANCELLED`, its `activeSlot` allocations are set to `NULL`, and its tickets become `cancelled`;
- the seats become bookable by another member;
- cancelling an `EXPIRED` or already `CANCELLED` reservation returns `409 INVALID_STATE`;
- another member's reservation returns `404` (object existence is not disclosed).

**Acceptance evidence:** `test/integration/reservations.test.js`, `test/integration/concurrency.test.js`; E2E cancellation step.

### WF6 — Automatic expiry

**Given** a hold whose `holdExpiresAt` has passed, **when** any reservation listing/detail is read, a confirmation is attempted, or the background sweeper runs, **then**

- the reservation becomes `EXPIRED`, allocations are released, and an audit event is written;
- confirmation and cancellation of the expired reservation are rejected;
- the released seats can be booked again.

**Acceptance evidence:** `test/integration/reservations.test.js`, `scripts/verify-concurrency.mjs` expiry race.

### WF7 — CON: concurrency and consistency

**Given** 20 authenticated members and one free seat, **when** they hold it simultaneously, **then**

- exactly one request returns `201`;
- the other 19 return `409 INSUFFICIENT_CAPACITY`;
- the database contains exactly one active allocation, one `HELD` reservation and zero tickets;
- no seat is ever allocated twice, and the invariant survives retries and payment races.

**Acceptance evidence:** `test/integration/concurrency.test.js`, `scripts/verify-concurrency.mjs`, `docs/evidence/concurrency.json`.

### WF8 — Administration

**Given** an administrator, **when** they manage events, **then**

- event creation validates a future start, title length, prices and ring capacities (≤ 20,000 / 6,000 / 20,000; at least one non-zero ring);
- numbered seats are generated transactionally, and a full stadium creates 46,000 seat rows;
- draft → published and → cancelled transitions are explicit; repeated identical transitions return `409 INVALID_EVENT_STATE`;
- admin lists support status/search filters and pagination.

**Acceptance evidence:** `test/integration/events.test.js`, `test/integration/auth.test.js`; E2E admin event creation.

### WF9 — AUD: audit and reconstruction

**Given** a reservation lifecycle, **when** an administrator opens its timeline, **then**

- the response contains the reservation, its tickets and chronologically ordered audit events;
- each event has actor (id/name/email or `system`), actor role, action, entity type/id, reservation id, outcome, timestamp and JSON details;
- the expected sequence is `reservation.held`, `payment.succeeded`, `reservation.confirmed`, `ticket.issued`, `reservation.cancelled`, `ticket.cancelled`;
- ordinary members receive `403`; anonymous callers `401`;
- there is no HTTP endpoint that mutates audit rows, and SQLite triggers reject `UPDATE`/`DELETE` even through the ORM.

**Acceptance evidence:** `test/integration/audit.test.js`, `scripts/verify-audit.mjs`, `docs/evidence/audit-timeline.json`.

## 4. Non-functional requirements

| Area | Requirement | Implementation |
| --- | --- | --- |
| Stack | JavaScript ESM, Express, Sequelize, SQLite | Yes; no TypeScript |
| Security | No plaintext passwords; server-side authn/authz; validation; safe cookies | scrypt, session middleware, ownership checks, whitelisted validation, `HttpOnly`/`SameSite` cookies |
| Errors | Consistent shape and UI states | `{ error: { code, message, details? } }`; loading/error/empty states in views |
| UI | Responsive, light/dark, flat and simple | CSS variables, `prefers-color-scheme`, persisted theme toggle, responsive tables/grids |
| Data integrity | Critical invariant at DB boundary | Unique active-seat index + immediate transactions |
| Testing | Unit, integration, negative auth, E2E, package scenarios | 61 backend tests + 1 Puppeteer workflow |
| Coverage | ≥70% statements, ≥60% branches | 93.93% / 82.2% measured |
| Performance | Reproducible load test with capacity discussion | Three levels, p50/p95/p99, throughput, bottleneck analysis |
| Auditability | Actor/time/target/action/outcome, reconstruction | Transactional append-only audit + timeline endpoint |
| Docs | Required docs, ADRs, AI usage | Present under `docs/` |

## 5. Out of scope and limitations

- Real payment provider, refunds to real cards, chargebacks and PCI scope.
- Multi-instance deployment and distributed locking; SQLite serializes one writer per file.
- Seat selection by exact seat number in the UI: the member chooses a ring and quantity, and the server allocates the next free numbered seats. This keeps the CON experiment and UX simple.
- Cryptographic audit chaining, external log shipping and WORM storage.
- Email verification, password reset, MFA, rate limiting and account lockout.
- Seat resale/transfer, dynamic pricing and waiting lists.
- Multi-tenant isolation (not part of the assigned packages).
