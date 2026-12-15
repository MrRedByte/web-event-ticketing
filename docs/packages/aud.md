# Package AUD — Auditability and Reconstruction

## Requirement

Record important events with actor, time, target, action and outcome. Required verification: reconstruct an object's history and prevent ordinary users from modifying audit records.

## Implementation

| Concern | Code | Mechanism |
| --- | --- | --- |
| Schema | `src/models.js` (`AuditLog`) | Actor id/role, action, entity type/id, reservation id, outcome, JSON details, timestamp |
| Writer | `src/services/audit.js` (`recordAudit`) | Inserts a row; accepts an optional transaction so it commits/rolls back with the business change |
| Lifecycle coverage | services/routes | Registration, login success/failure, logout, event created/published, reservation held/confirmed/expired/cancelled, ticket issued/cancelled, payment succeeded/failed/refunded/refund-failed |
| Immutability | `src/db.js` | Triggers `audit_logs_no_update` and `audit_logs_no_delete` raise `audit_logs is append-only` |
| Query API | `src/routes/admin.js` | Filter by action, entity type/id, reservation, actor, outcome and time range; pagination and sort whitelist |
| Reconstruction | `GET /api/admin/audit/timeline/:reservationId` | Reservation + tickets + related audit events ordered chronologically |
| UI | `public/js/views/admin-audit.js`, `admin-timeline.js` | Filterable log, timeline, JSON download |
| Authorization | `requireAdmin` | Members `403`, anonymous `401`; no mutation route exists |

### What is recorded

- **Actor:** authenticated user id, name and email when available; otherwise `actorRole=system`. Failed logins have `actorId=null` and the attempted email in details.
- **Target:** `entityType` and `entityId`, plus `reservationId` for correlation.
- **Action:** stable dotted names such as `reservation.confirmed`, `payment.refunded`.
- **Outcome:** `success` or `failure`.
- **Time:** database `createdAt`.
- **Evidence:** seat ids, quantity, unit/total price, currency, payment/charge id, refund reason, applied flag, role, tier.

### Reconstruction example

For one hold → pay → cancel lifecycle, the timeline endpoint returns (latest run, `docs/evidence/audit-timeline.json`):

```
reservation.held       member  reservation #5  success
payment.succeeded      member  reservation #5  success  charge ch_…
reservation.confirmed  member  reservation #5  success
ticket.issued          member  reservation #5  success
reservation.cancelled  member  reservation #5  success
ticket.cancelled       member  reservation #5  success
```

The response also contains the reservation (status `CANCELLED`, payment reference) and the cancelled ticket record.

## Required verification

### Automated tests

`test/integration/audit.test.js`:

1. Full lifecycle reconstruction with exact action order, actor identity, ticket record, payment reference, and no `passwordHash` leakage.
2. Filtering by reservation, action and entity, plus pagination and invalid-outcome validation.
3. Failed login recorded with `outcome=failure`, `actorId=null`, attempted email.
4. Members `403`, anonymous `401`, no `PATCH`/`DELETE` audit endpoints.
5. ORM `UPDATE` and `DELETE` rejected by SQLite triggers; row unchanged.

E2E additionally opens the timeline in the browser and checks the six actions.

### Reproducible evidence

```bash
npm run verify:aud
```

Writes `docs/evidence/audit-timeline.json` with the full reconstruction and PASS/FAIL checks. Latest run: all 14 checks passed.

## Alternatives and reasoning

| Alternative | Trade-off | Outcome |
| --- | --- | --- |
| Application log file | Easy, but not transactional/queryable and easy to tamper with | Rejected |
| Full event sourcing | Complete history, but requires rebuilding aggregates and a much larger change | Rejected as disproportionate |
| External WORM/log service | Strong integrity, network and cost dependencies | Rejected for free/local scope |
| Trigger-based append-only table without transaction integration | Tamper-resistant but can diverge from business state | Rejected |
| **Relational audit table + transactional writes + triggers + timeline API** | Bounded scope, queryable, consistent, tamper-resistant through the app | **Selected** |

## Limitations

- Triggers stop application-level mutation, not a database administrator editing the SQLite file. No hash chain, signature or external anchoring.
- No retention/archival policy; the table grows indefinitely.
- `details` is flexible JSON, not a versioned event schema; consumers tolerate optional fields.
- Member-initiated cancellation cancels tickets and records the event, but does not model a real refund; only the expiry race exercises the mock refund path.
- Audit is pull-based; there are no notifications or real-time subscribers.
- No coverage of direct filesystem tampering or backup restoration drills.

## Rubric mapping

- **Correct implementation:** transactional audit rows, complete lifecycle coverage, admin-only query/reconstruction, DB-enforced append-only.
- **Reproducible tests/evidence:** 5 integration tests, verification script, JSON timeline evidence, E2E UI check.
- **Alternatives/reasoning:** ADR 0002 compares log files, event sourcing, external WORM and the selected design.
- **Limitations:** tamper boundary, retention, schema flexibility and refund modelling are explicit.
