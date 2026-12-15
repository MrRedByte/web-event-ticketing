# Stadium Ticketing — Event Reservations

Full-stack event ticketing for a fixed 46,000-seat stadium. Members hold numbered seats for a limited time, pay through a local mock gateway, receive tickets, and can cancel. Administrators create events, publish or cancel them, and reconstruct any reservation from an append-only audit trail.

Built with **Node.js + Express 5**, **Sequelize 6 + SQLite**, **cookie sessions**, and a **dependency-free vanilla JavaScript SPA**. The two mandatory architectural packages are **CON** (concurrency and consistency) and **AUD** (auditability and reconstruction).

> **Deviation from the standard stack:** the general specification suggests React + Vite. This project deliberately uses plain HTML/CSS/ES modules served by Express instead, because the UI is small, the course requires no TypeScript, and a build step adds no value for this scope. The trade-off and rationale are recorded in [`docs/adr/0003-vanilla-js-frontend.md`](docs/adr/0003-vanilla-js-frontend.md).

## Quick start

Requirements: Node.js 20+ (tested on Node 24), npm, no external database.

```bash
npm install
npm run seed      # creates data/ticketing.sqlite with demo users, events and 200 reservations
npm start         # http://127.0.0.1:3000, mock payment on :4000
```

Then open <http://127.0.0.1:3000>. Port 4000 is the bundled payment simulator, not the application; opening it shows a JSON description of `/health`, `/charge` and `/refund`.

Seeded accounts:

| Role | Email | Password |
| --- | --- | --- |
| Administrator | `admin@example.com` | `Admin123!` |
| VIP member | `vip@example.com` | `User123!` |
| Regular member | `regular@example.com` | `User123!` |
| Reduced member | `reduced@example.com` | `User123!` |

`npm run seed` recreates `data/ticketing.sqlite` from scratch: it is destructive for existing local data. Use `npm run seed -- --reservations=50` for a smaller dataset.

### Troubleshooting startup

- **Port 3000 already in use:** another app instance is running. Stop it, or run with `PORT=3100 npm start` (and open the new port).
- **Port 4000 already in use:** the app reuses the existing gateway at `PAYMENT_URL`; this is expected when an instance is already running. If you change `PAYMENT_PORT`, set `PAYMENT_URL` to match.
- **`http://127.0.0.1:4000/` shows JSON about `/charge`:** that is the payment simulator, not the UI. Use `http://127.0.0.1:3000`.

### Configuration

Copy `.env.example` to `.env` and adjust as needed. Important variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `./data/ticketing.sqlite` | SQLite file |
| `SESSION_SECRET` | dev-only value | Cookie signing secret; set a long random value outside development |
| `HOLD_SECONDS` | `600` | Reservation hold lifetime |
| `SWEEP_INTERVAL_MS` | `5000` | How often expired holds are released |
| `PAYMENT_PORT` / `PAYMENT_URL` | `4000` / `http://127.0.0.1:4000` | Mock gateway bind/connect address |
| `PAYMENT_TIMEOUT_MS` | `2000` | Client timeout for gateway calls |
| `PAYMENT_FAULT_MODE` | `none` | `none`, `decline` or `timeout` for reproducible failure experiments |
| `START_MOCK_PAYMENT` | `1` | Start the bundled gateway with the app; `0` uses an external service |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `SEED_PASSWORD` | demo values | Seed credentials |
| `TRUST_PROXY` | `0` | Set `1` behind a trusted reverse proxy so secure cookies work in production |

## What the application does

**Member workflows**

1. **Register / log in** with a tier; browse published upcoming events with search, sorting and pagination.
2. **Hold seats** in one ring (1–N seats depending on tier); the server atomically allocates specific numbered seats and starts a countdown.
3. **Pay and confirm** through the mock gateway; tickets with unique codes are issued. Confirming twice is idempotent.
4. **Cancel** a hold or confirmed reservation; seats are released and tickets are cancelled. Members only ever see their own reservations and tickets.

**Administrator workflows**

1. Create events with per-ring capacities and base prices; numbered seats are materialized in a transaction.
2. Publish drafts or cancel events.
3. Inspect all reservations with filters and pagination.
4. Read the append-only audit log and reconstruct a reservation's complete history, including tickets and payment references; download it as JSON.

**Stadium and tiers**

- Rings: Lower 20,000, Middle 6,000, Upper 20,000 numbered seats.
- VIP: 1.5× price, max 6 seats per reservation.
- Regular: 1× price, max 4 seats.
- Reduced: 0.5× price, max 2 seats.
- Prices are stored as integer minor units (bani) and rendered as RON.

**Critical invariants**

- A seat can hold at most one **active** allocation. This is enforced by the unique index on `reservation_seats(seatId, activeSlot)` where `activeSlot = 1` for active rows and `NULL` for released rows, plus `BEGIN IMMEDIATE` transactions.
- Reservations follow an explicit state machine: `HELD → CONFIRMED | EXPIRED | CANCELLED`, `CONFIRMED → CANCELLED`; `EXPIRED` and `CANCELLED` are terminal.
- Audit rows are append-only at the database boundary: SQLite triggers reject `UPDATE` and `DELETE` on `audit_logs`.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm start` | Production-style start (also starts the mock payment gateway) |
| `npm run dev` | Start with `node --watch` |
| `npm run seed` | Recreate demo data |
| `npm test` | Unit + integration tests (Node test runner, serial execution) |
| `npm run coverage` | c8 statement/branch coverage + HTML report in `coverage/` |
| `npm run test:e2e` | Puppeteer end-to-end workflow |
| `npm run verify:con` | 20-way concurrency experiment + expiry-vs-payment race; writes `docs/evidence/concurrency.json` |
| `npm run verify:aud` | Full audit reconstruction and immutability checks; writes `docs/evidence/audit-timeline.json` |
| `npm run load` | Three-level load test; writes `docs/evidence/load-test.json` |
| `npm run demo:reservations` | Creates demo reservations on the **running** seeded server |

`verify:*` and `load` start their own isolated app and mock gateway on temporary databases, so they neither need nor modify the development server.

## API overview

All responses are JSON. Errors use `{ "error": { "code", "message", "details?" } }`.

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | public | Create account and session |
| `POST` | `/api/auth/login` | public | Log in |
| `POST` | `/api/auth/logout` | session | Log out |
| `GET` | `/api/auth/me` | public | Current user or `null` |
| `GET` | `/api/events` | public | Published events; `search`, `when`, `sort`, `order`, `page`, `pageSize` |
| `GET` | `/api/events/:id` | public | Event detail; drafts visible to admins |
| `POST` | `/api/reservations` | member | Hold `{ eventId, ring, quantity }` |
| `GET` | `/api/reservations` | member | Own reservations; optional `status` |
| `GET` | `/api/reservations/:id` | member/admin | Own reservation detail |
| `POST` | `/api/reservations/:id/confirm` | member | Charge gateway, confirm, issue tickets (idempotent) |
| `POST` | `/api/reservations/:id/cancel` | member/admin | Release seats and cancel tickets |
| `GET` | `/api/tickets` | member | Own tickets |
| `GET` | `/api/tickets/:id` | owner/admin | Ticket detail |
| `GET/POST` | `/api/admin/events` | admin | List/create events |
| `PATCH` | `/api/admin/events/:id/status` | admin | Publish or cancel |
| `GET` | `/api/admin/reservations` | admin | All reservations with filters |
| `GET` | `/api/admin/audit` | admin | Filtered, paginated audit log |
| `GET` | `/api/admin/audit/timeline/:reservationId` | admin | Reconstructed history + tickets |

The mock gateway exposes `GET /health`, `POST /charge` and `POST /refund` on port 4000 (and a descriptive `GET /`). Charges and refunds are idempotent by key; `faultMode` can force `decline` or `timeout`.

## Project layout

```
src/
  app.js, server.js        Express app factory, bootstrap, sweeper
  config.js, db.js         env configuration, SQLite pragmas and triggers
  models.js                Sequelize schema, indexes and associations
  auth/                    scrypt password hashing, session middleware
  domain/                  tier rules and reservation state machine
  services/                reservations, events, seats, availability, audit, payment client
  routes/                  auth, public events, reservations, tickets, admin
  serializers.js           DTO mapping (never leaks password hashes)
  payment-service.js       bundled mock payment gateway
  seed.js                  demo data generator
public/
  index.html, styles.css   flat light/dark theme, responsive layout
  js/app.js                hash router and shell
  js/views/                member and admin views
test/
  unit/, integration/, e2e/
scripts/
  verify-concurrency.mjs, verify-audit.mjs, load-test.mjs, demo-reservations.mjs
docs/
  requirements, architecture, ADRs, testing, capacity, AI usage, package notes, evidence
```

## Tests, coverage and measured results

Last recorded run on this machine (Node 24.22.3, Linux):

- `npm test`: **61 tests passing** (unit + integration, including the CON and AUD scenarios).
- `npm run test:e2e`: **1 full Puppeteer workflow passing** (registration, admin event creation, hold, payment, tickets, cancellation, audit reconstruction, responsive check).
- `npm run coverage`: **93.93% statements**, **82.2% branches** over `src/**` (excluding `src/server.js` and `src/seed.js`; see [`docs/testing.md`](docs/testing.md)).
- `npm run verify:con`: 20 concurrent holds against 1 seat → **1 success / 19 conflicts / exactly 1 active allocation**; expiry-versus-payment race → rejected, expired, refunded, seat rebooked.
- `npm run verify:aud`: full lifecycle reconstruction with immutable audit rows and no mutation endpoints.
- `npm run load`: three levels (25/100/250 concurrent members); all consistency checks pass. At 250 members, hold p50 **1144 ms**, p95 **2265 ms**, throughput **105 req/s**. See [`docs/capacity.md`](docs/capacity.md) and `docs/evidence/load-test.json`.

## Documentation

- [Requirements and acceptance criteria](docs/requirements.md)
- [Architecture and data model](docs/architecture.md)
- [Testing strategy, coverage and gaps](docs/testing.md)
- [Capacity planning and load results](docs/capacity.md)
- [AI-assisted engineering summary](docs/ai-usage.md)
- [CON package](docs/packages/con.md) and [AUD package](docs/packages/aud.md)
- ADRs: [CON](docs/adr/0001-con.md), [AUD](docs/adr/0002-aud.md), [vanilla frontend](docs/adr/0003-vanilla-js-frontend.md)
- Reproducible evidence: `docs/evidence/`

## Security and limitations

- Passwords use salted scrypt; only hashes are stored. Sessions are signed, `HttpOnly`, `SameSite=Lax` cookies; `Secure` is enabled when `NODE_ENV=production`. There is no token/local-storage authentication.
- **CORS is intentionally not enabled**: the SPA and API share an origin, browsers send the session cookie only to this origin, and cross-origin API calls are not part of the contract.
- Every admin route and every object read/write checks server-side role or ownership. SQL is parameterized through Sequelize; input is validated and whitelisted. Unexpected server errors return a generic `500` without stack traces or request bodies, while expected failures use the consistent `{ error: { code, message, details? } }` shape.
- Security headers include CSP (`script-src 'self'`), `X-Content-Type-Options`, `X-Frame-Options` and `Referrer-Policy`. Inline styles are allowed for small layout tweaks.
- SQLite is a single-writer database. Write transactions are serialized in-process, which is correct and predictable for one Node process but does **not** coordinate multiple app instances. Horizontal scaling would require PostgreSQL (or a shared writer) and the same constraints; the unique active-seat index is portable.
- The payment gateway is a local simulator, not a real PSP. No card data is collected.
- Audit rows are protected against ordinary application mutation by database triggers, but a database administrator with direct file access can still alter the file; cryptographic chaining or external log shipping is out of scope.
- The frontend is not a single-page-build artifact; browser caching is intentionally disabled outside production.

## Reproducibility notes

- `data/`, `.env` and SQLite files are not committed. Run `npm run seed` once after installing.
- The load and verification scripts use temporary databases and ephemeral ports; results in `docs/evidence/` include the Node version, CPU and OS so they are not compared naively across machines.
- Do not run `npm run seed` against a database you want to keep.
